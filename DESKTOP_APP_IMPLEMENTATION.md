# DineHub Desktop App — KDS/KPS, Print Slip Preview & POS Customer Autocomplete

## Context

You are implementing features in the **DineHub Desktop App** (separate repository from the backend). The backend (NestJS 11 + Prisma + PostgreSQL) exposes the APIs listed below at `https://api.dininghub.in/api/v1`. The desktop app is an Electron-based Windows application that communicates with this backend.

Backend configuration is stored per-tenant in `RestaurantSettings`. The desktop app must read these settings and drive both **KDS (Kitchen Display System)** and **KPS (Kitchen Printing System)** modes, provide a **print slip preview**, and implement **POS customer phone autocomplete**.

---

## 1. Backend API Endpoints to Integrate

All endpoints require a JWT Bearer token (`Authorization: Bearer <access_token>`) except where noted. Tenant context comes from the JWT payload.

### Kitchen Output Configuration

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/v1/pos/settings/kitchen-output` | GET | Returns kitchen output mode (`KDS`, `KPS`, `HYBRID`, `DISABLED`), printer ID, copies, paper size, font size, line spacing, field visibility flags |
| `/api/v1/pos/settings/kitchen-output` | PATCH | Update kitchen output configuration |
| `/api/v1/pos/settings/printers` | GET | List active printers for tenant (id, name, type, connection, address, isDefault, config) |
| `/api/v1/pos/settings/printers/test` | POST | Send a test print to validate printer config |
| `/api/v1/pos/settings/kitchen-output/preview` | POST | Render kitchen ticket preview (no physical print). Returns `ticketContent` (plain text ESC/POS) and `isSample` flag |

### Customer Autocomplete

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/v1/pos/customers/search?phone=<normalized>&limit=10` | GET | Debounced customer search within tenant. Returns matching customers (id, name, phone, email, etc.) |
| `/api/v1/pos/customers/phone/<phone>` | GET | Exact phone match |
| `/api/v1/pos/customers/<id>` | GET | Get customer by ID |
| `/api/v1/pos/customers` | POST | Create new customer |

### Orders (existing)

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/v1/orders` | POST | Create order (include `customerId` when a customer is selected) |
| `/api/v1/orders/:id` | GET | Get order details (for ticket preview from real order) |

### Socket.io Events (KDS Real-time)

Connect to the backend Socket.io namespace with JWT auth. Join `tenant:<tenantId>` and optionally `branch:<branchId>` rooms.

Events emitted by the backend:
- `new_order` — new order received (KDS should add to queue)
- `order_status_updated` — order status changed (PREPARING → READY → COMPLETED)
- `kitchen_order_updated` — KOT update (items added)

---

## 2. Feature 1: KDS / KPS Configuration Screen

### Requirements

Create a settings page in the desktop app (e.g., `Settings > Kitchen Output` or `POS > Kitchen Settings`) with:

**A. Kitchen Output Mode Selector**
- Four mutually exclusive modes: **KDS**, **KPS**, **Hybrid**, **Disabled**
- Default: `KDS`
- Persist selection via `PATCH /api/v1/pos/settings/kitchen-output`

**B. KPS-Specific Settings** (visible when mode is `KPS` or `Hybrid`)
- Kitchen printer dropdown (populated from `GET /api/v1/pos/settings/printers`, filtered to `type: KITCHEN` or `RECEIPT`)
- Ticket copies (1–10, default 1)
- Paper size: `58mm`, `80mm`, `custom` (default `80mm`)
- Font size (8–24, default 12)
- Line spacing (1–3, default 1)

**C. Ticket Field Visibility** (checkboxes, all default true)
- Restaurant Name
- Branch Name
- Table Number
- Captain / Staff Name
- Timestamps
- Item Notes
- Modifiers

**D. Actions**
- **Test Print**: sends `POST /api/v1/pos/settings/printers/test` with selected printer and copies; shows success/failure message
- **Preview Ticket**: calls `POST /api/v1/pos/settings/kitchen-output/preview` with current config; renders ticket in a preview panel using sample data
- **Save / Cancel**: save persists via PATCH; cancel discards

**Validation Rules**
- Cannot save `KPS` or `Hybrid` mode without selecting a valid kitchen printer
- Cannot save without tenant context (from JWT)
- Only users with `OWNER`, `ADMIN`, `BRANCH_MANAGER`, or `RESTAURANT_MANAGER` roles can access this screen

---

## 3. Feature 2: Print Slip Preview

### Requirements

Create a print preview panel (can be embedded in the kitchen settings page or as a modal):

**A. Preview Types**
- Kitchen Order Ticket (primary)
- Optionally Customer Receipt (reuse same renderer if backend supports it)

**B. Live Preview**
- While editing kitchen settings, update the preview in real-time (or on "Refresh Preview" button click)
- Support toggling between `58mm` and `80mm` paper widths
- Show a **"SAMPLE DATA"** badge when preview uses sample data (no order ID)
- Render ticket using the **same logic as actual printing** — do not maintain two separate templates

**C. Preview Content**
- Restaurant name, branch name (if enabled)
- Order number, order type, table number, captain name, timestamp
- Items: quantity × name, variant, modifiers, notes
- Subtotal, total
- `REPRINT` marker if applicable

**D. Test Print Action**
- Button to send the current preview ticket to the configured kitchen printer via `POST /api/v1/pos/settings/printers/test`
- Show success/error message based on API response

**E. Real Print Action**
- Trigger actual physical print through the desktop printing subsystem (see Section 5)

---

## 4. Feature 3: POS Customer Phone Autocomplete

### Requirements

In the POS billing/checkout screen:

**A. Phone Input**
- Text input for customer phone number
- Normalize input: strip all characters except digits and leading `+` (e.g., `+91 9876-543210` → `+919876543210`)

**B. Debounced Autocomplete**
- After user stops typing for 300ms, if phone has ≥ 3 digits, call `GET /api/v1/pos/customers/search?phone=<normalized>&limit=10`
- Show suggestions dropdown below the input
- Each suggestion shows: customer name (bold), phone number (muted)
- Support keyboard navigation: ↑/↓ to highlight, Enter to select, Escape to close
- Click outside to close dropdown

**C. Selection Behavior**
- When a customer is selected:
  - Auto-fill the customer name field (only if empty or placeholder like "Walk-in"/"Guest")
  - Auto-fill the phone field
  - Store the customer ID in a hidden field for order creation
- Do **not** overwrite a manually entered name if the user has already typed something

**D. State Management**
- If user edits the phone after selecting a customer, clear the selection (name, phone, customer ID)
- Show "No matching customers found" when search returns empty
- Show error state if search API fails (do not block checkout)
- Support manual customer entry when no match exists

**E. Order Creation**
- When placing the order, include `customerId` in the `POST /api/v1/orders` body if a customer was selected
- Guest checkout (no customer) continues to work without `customerId`

---

## 5. Feature 4: Kitchen Display System (KDS) Screen

### Requirements

Create a dedicated KDS screen (full-screen kitchen monitor):

**A. Real-Time Connection**
- Connect to backend Socket.io with JWT token in auth header
- Join room `tenant:<tenantId>` from JWT payload
- If user has branch assignment, also join `branch:<branchId>`

**B. Order Queue**
- Listen for `new_order` events: add order to the top of the queue with status `New`
- Listen for `order_status_updated` / `kitchen_order_updated`: update existing order row
- Each order shows:
  - Order number (large)
  - Table number (if dine-in)
  - Order type (Dine-in / Takeaway / Delivery / Online)
  - Items: quantity × name, variant, modifiers, notes
  - Timestamp
  - Status badge: New (blue) → Preparing (yellow) → Ready (green) → Completed (gray)

**C. Status Transitions**
- Kitchen staff tap buttons to advance: `Mark Preparing`, `Mark Ready`, `Mark Completed`
- These should call `PATCH /api/v1/orders/:id/status` with the new status
- Only allow valid transitions per backend rules:
  - PENDING → CONFIRMED / CANCELLED
  - CONFIRMED → PREPARING / CANCELLED
  - PREPARING → READY / CANCELLED
  - READY → COMPLETED / CANCELLED

**D. Branch Filtering**
- KDS only shows orders for the tenant's authorized branch(es)
- If multiple branches, allow switching between branch views

**E. Reconnection & Recovery**
- On Socket.io disconnect, show reconnection indicator
- On reconnect, re-join tenant/branch rooms
- On app startup, fetch recent orders via `GET /api/v1/orders?status=PENDING,CONFIRMED,PREPARING,READY` to restore queue state

---

## 6. Feature 5: Kitchen Printing System (KPS) / Actual Printing

### Requirements

**A. Printing Architecture**
- The backend does **not** have direct hardware access. It returns ticket content as plain ESC/POS-compatible text.
- The desktop app is responsible for sending this text to a physical thermal printer.

**B. Print Flow**
1. User configures kitchen printer in settings (stored on backend)
2. When an order is created or KOT updated, backend emits Socket.io event
3. Desktop app receives order, renders ticket using the **same logic as preview**
4. App sends ticket to the configured printer via:
   - **Preferred**: ESC/POS over USB/Bluetooth using a Node.js library (e.g., `escpos`, `escpos-usb`)
   - **Fallback**: `window.print()` with a print-specific CSS stylesheet sized to 58mm/80mm
5. Report success/failure to user. Do **not** claim success unless the printer driver confirms receipt.

**C. Duplicate Prevention**
- Reprints must be marked with a `REPRINT` header
- Reprinting must **not** create a new order
- Use idempotency keys for order creation to prevent duplicates on retry

**D. Test Print**
- `POST /api/v1/pos/settings/printers/test` validates printer config and returns test result

---

## 7. Technical Stack Recommendations

| Layer | Technology |
|-------|------------|
| Framework | Electron (for desktop hardware access) or Tauri |
| Frontend | React / Vue / plain HTML+JS (match existing codebase style) |
| Printing | `escpos` / `escpos-usb` for ESC/POS thermal printers; `electron-print` or `puppeteer` as fallback |
| Socket.io | `socket.io-client` |
| HTTP client | `axios` or `fetch` |
| State management | Redux / Zustand / React Context |
| Styling | CSS (58mm/80mm print media queries) |

---

## 8. Configuration Mapping

The desktop app should map backend `RestaurantSettings` fields to UI:

| Backend Field | UI Control |
|---------------|------------|
| `kitchenOutputMode` | Mode selector (KDS/KPS/Hybrid/Disabled) |
| `kitchenPrinterId` | Kitchen printer dropdown |
| `kitchenTicketCopies` | Copies input (1–10) |
| `kitchenPaperSize` | Paper size selector (58mm/80mm/custom) |
| `kitchenFontSize` | Font size input (8–24) |
| `kitchenLineSpacing` | Line spacing input (1–3) |
| `kitchenShowRestaurantName` | Checkbox |
| `kitchenShowBranchName` | Checkbox |
| `kitchenShowTableNumber` | Checkbox |
| `kitchenShowCaptainName` | Checkbox |
| `kitchenShowTimestamps` | Checkbox |
| `kitchenShowItemNotes` | Checkbox |
| `kitchenShowModifiers` | Checkbox |

---

## 9. Acceptance Criteria / Definition of Done

1. ✅ Restaurant owner can open Kitchen Settings and toggle between KDS, KPS, Hybrid, Disabled modes
2. ✅ KPS/Hybrid mode cannot be saved without a valid kitchen printer selected
3. ✅ Test Print successfully sends a ticket to the configured printer (or shows clear error)
4. ✅ Print Preview renders ticket with sample data, shows "SAMPLE DATA" badge
5. ✅ Preview matches actual print output (same rendering logic)
6. ✅ KDS screen receives orders in real-time via Socket.io, filtered by tenant and branch
7. ✅ Kitchen staff can transition order status (New → Preparing → Ready → Completed)
8. ✅ POS cashier enters phone, sees matching customer suggestions, selects one, name auto-fills
9. ✅ Order is created with `customerId`; guest checkout still works
10. ✅ Phone search is debounced, tenant-isolated, and limited to 10 results
11. ✅ Invalid/unauthorized access to settings is handled gracefully
12. ✅ All changes persist via the backend PATCH endpoints

---

## 10. Out of Scope (Backend Handles These)

- Prisma schema changes and database migrations (already done on backend)
- API endpoint implementation (already done on backend)
- JWT authentication and tenant context (already done on backend)
- SMTP email for reset/invitation (already done on backend)

---

## 11. Suggested File Structure (Desktop App)

```
src/
  components/
    KitchenSettings.vue        # KDS/KPS configuration form
    PrintPreview.vue           # Ticket preview panel
    CustomerAutocomplete.vue   # Phone search + suggestions
    KDScreen.vue               # Kitchen display order queue
    OrderTicket.vue            # Individual order card on KDS
  services/
    api.ts                     # Axios instance with JWT interceptor
    kitchen-api.ts             # Kitchen output endpoints
    customer-api.ts            # Customer search endpoints
    order-api.ts               # Order endpoints
    socket.ts                  # Socket.io connection manager
    printer.ts                 # ESC/POS printing service
  stores/
    kitchen-settings.ts        # Pinia/Redux store for kitchen config
  views/
    PosCheckout.vue            # POS billing screen with autocomplete
```

---

## Notes for Implementers

- **Do not hardcode** tenant IDs, printer IDs, or production URLs. Read from backend API responses and JWT.
- **Do not assume silent printing works** in a browser context. Use Electron's native printing or ESC/POS USB for reliable kitchen printing.
- **Do not weaken authentication.** All settings and printing endpoints require valid JWT with tenant context.
- **Do not expose customer PII** on kitchen tickets beyond what the backend configuration allows (name, phone are optional and controlled by visibility flags).
- **Test with actual thermal printer hardware** before production deployment. The backend cannot verify physical print output.
