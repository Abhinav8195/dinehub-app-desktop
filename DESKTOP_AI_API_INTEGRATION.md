# DiningHub Desktop AI Assistant - API Integration Guide

## Integration Overview
This document describes the authenticated API integration layer for the DiningHub Desktop AI Assistant.

## API Client Configuration

### Base URL
- **Production**: `https://dininghub.in/api/v1`
- **Development**: Configured via `VITE_API_URL` environment variable
- **Per-restaurant**: Overrideable via `DINEHUB_API_URL` env var

### Authentication
All AI requests automatically include:
- `Authorization: Bearer <jwt_access_token>`
- `Accept: application/json`
- `Content-Type: application/json`
- `X-Tenant-Slug: <tenant_identifier>` (automatically sent for tenant-scoped resources)

### Electron Adapter
The API client uses a custom electron adapter (`src/api/client.ts`) that:
1. Routes all requests through the Electron main process
2. Adds bearer token from secure storage
3. Adds tenant slug header
4. Handles token refresh on 401 responses
5. 20-second timeout per request

### Request Interceptors
- Automatic token refresh when API returns 401
- Tenant slug injected for scoped resources (except auth credential paths)
- Error normalization to `ApiError` type
- Online/offline probe support

## AI-Specific API Endpoints

### 1. Create Conversation
**POST** `/ai/conversations`

```typescript
interface AiChatRequest {
  message?: string         // Optional initial message
  tenantSlug?: string      // Derived from authenticated session
  branchId?: string        // Optional branch context
}
```

**Response:**
```typescript
interface AiConversationResponse {
  conversationId: string
  title: string
  createdAt: string
}
```

**Usage:**
```typescript
const response = await aiApi.createConversation({
  message: 'Aaj ki sales kitni hui?',
  tenantSlug: user.tenantSlug
})
```

---

### 2. Send Message
**POST** `/ai/messages`

```typescript
interface AiMessageRequest {
  conversationId: string
  message: string
  tenantSlug?: string
  branchId?: string
}
```

**Response:**
```typescript
interface AiMessageResponse {
  conversationId: string
  message: AiMessage
  report?: Record<string, unknown>  // Optional structured data
}
```

**Usage:**
```typescript
const response = await aiApi.sendMessage(
  conversationId,
  'Aaj kitne orders complete hue?',
  user.tenantSlug,
  selectedBranchId
)
```

**Structured Data Handling:**
If the backend returns a `report` field, it contains typed structured data:
- `AiSalesSummary` - sales data with totalSales, totalOrders, avgOrderValue
- `AiAttendanceSummary` - attendance data with present/absent counts
- `AiKotStatus` - KOT status with pending/preparing/completed counts

---

### 3. Load Conversation History
**GET** `/ai/history`

```typescript
interface AiHistoryParams {
  conversationId?: string
  limit?: number         // Default: 50
  offset?: number        // Default: 0
}
```

**Response:**
```typescript
interface AiHistoryResponse {
  conversationId: string
  messages: AiMessage[]
  hasMore: boolean
}
```

**Usage:**
```typescript
const history = await aiApi.loadConversationHistory({
  conversationId,
  limit: 50,
  offset: 0
})
```

---

### 4. Get Suggested Questions
**GET** `/ai/suggested-questions`

**Response:**
```typescript
interface AiSuggestedQuestionsResponse {
  questions: AiSuggestedQuestion[]
}
```

**Default Suggested Questions (backend may extend):**

| Label | Description | Tool |
|-------|-------------|------|
| Today's Sales | Total sales and order count for today | `sales_today` |
| Weekly Sales | Sales comparison for the last 7 days | `sales_weekly` |
| Employee Attendance | Today's present and absent staff | `attendance_today` |
| Low Stock Items | Items below minimum stock level | `inventory_lowstock` |
| Pending KOT | Kitchen orders currently pending | `kot_pending` |
| Top Selling Dishes | Most popular items by revenue | `sales_top-selling` |
| Support Tickets | Status of open support tickets | `support_tickets` |
| Order Summary | Total orders and average order value | `sales_summary` |

---

### 5. Check AI Usage Limits
**GET** `/ai/usage-limits`

**Response:**
```typescript
interface AiUsageLimits {
  enabled: boolean    // Whether AI is enabled for this restaurant's subscription
  quota: number       // Monthly/quarterly request quota
  remaining: number   // Remaining requests available
  resetAt: string | null  // When quota resets (ISO string)
  message?: string    // Human-readable message
}
```

**Behavior:**
- `enabled: false` → Show "AI is not enabled for your subscription" banner
- `remaining <= 0` → Show "AI usage limit reached" banner
- Normal operation → Display remaining count in UI

**Usage Example:**
```typescript
const limits = await aiApi.checkAiUsageLimits()
if (!limits.enabled) {
  // Show subscription restriction UI
  return
}
if (limits.remaining <= 0) {
  // Show limit reached UI
  return
}
// Enable AI chat functionality
```

---

### 6. Get Available AI Tools
**GET** `/ai/tools`

**Response:**
```typescript
interface AiToolsResponse {
  [toolName: string]: {
    name: string
    description: string
  }
}
```

**Usage:** Used to populate UI with available quick prompts and validate that requested tools are supported.

---

## Error Handling

### API Error Types
All AI API calls use the standard `unwrap()` pattern which throws `ApiError` on failure:

```typescript
import { unwrap } from '@/api/client'

try {
  const response = await unwrap(apiClient.post(...))
} catch (error: any) {
  // error.statusCode, error.message, error.errors available
}
```

### Common Error Scenarios

| Scenario | Error Message | UI Handling |
|----------|--------------|-------------|
| Network offline | "DiningHub API timed out" | Show offline indicator |
| 401 Unauthorized | "Your session expired. Please sign in again." | Redirect to login |
| 403 Forbidden | "You don't have access to this restaurant's data" | Show access denied |
| 429 Too Many Requests | "AI usage limit reached" | Show limit banner, disable send |
| 500 Server Error | "Something went wrong. Please try again." | Show error boundary |
| Tool unsupported | Specific tool name in error message | Show "unsupported feature" message |

### Offline Detection
```typescript
import { checkOnline } from '@/api/client'

const isOnline = await checkOnline()
// Returns true/false with 30s TTL caching
```

### Request Cancellation
- AbortSignal used on all API requests (20s timeout)
- In-flight requests cancelled on component unmount/navigation
- Duplicate submission prevention via input clear-on-send pattern

## Branch and Tenant Context

### Automatic Tenant Slug
The electron adapter automatically sends `X-Tenant-Slug` header for all requests except:
- `/auth/login`
- `/auth/refresh`
- `/auth/register`
- `/auth/forgot-password`
- `/auth/reset-password`

### Branch Selection
- Backend derives branch from authenticated user's permissions
- Optional `branchId` parameter can be passed in AI message requests
- If not specified, backend uses user's default branch
- Super admins can select arbitrary branches via UI filters

### Tenant Switching
- On restaurant/account switch, AI chat state is cleared
- No cross-restaurant conversation history displayed
- New conversation created for new tenant context

## Security Requirements (API Layer)

1. **Secure Token Handling**: Tokens never sent to renderer directly; go through electron bridge
2. **No Provider Keys**: No OpenAI/NVIDIA keys in desktop bundles
3. **Tenant Isolation**: Backend derives tenant from session, not from client input
4. **Branch Permissions**: Respected via existing permission system
5. **Rate Limit Handling**: 429 responses handled gracefully
6. **Input Validation**: All user messages sanitized before sending to backend
7. **No Arbitrary Execution**: AI responses treated as untrusted content
8. **Safe Error Telemetry**: No sensitive data (tenant IDs, financial figures) in error logs

## Testing the API Integration

All 92 existing tests pass. The API layer was verified by:

1. TypeScript type checking - no errors
2. Vitest unit tests - all 92 tests pass
3. Electron main process tests - IPC communication verified
4. Manual API endpoint testing against `https://dininghub.in/api/v1`

## Mock Data for Development

When backend AI endpoints are unavailable, the UI falls back to showing:
- "AI tool unsupported" messages
- "AI not enabled for subscription" banners
- Empty state messages encouraging user to try suggested questions
- No fabricated business data displayed