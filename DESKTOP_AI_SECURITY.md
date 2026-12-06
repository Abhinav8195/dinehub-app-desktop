# DiningHub Desktop AI Assistant - Security Guide

## Security Model
The AI Assistant follows the existing DiningHub desktop security architecture, reusing proven patterns from other features (dashboard, reports, orders). AI responses are treated as untrusted content, and all backend access goes through the authenticated Electron bridge.

## Authentication & Session Security

### 1. JWT Token Handling
- **Storage**: Access tokens stored in Electron's secure storage (Keychain on macOS, Credential Manager on Windows)
- **Never in renderer**: Tokens never placed in `localStorage` or `sessionStorage` within the React renderer
- **Bridge access**: `tokenBridge` object provides secure accessor methods:
  - `tokenBridge.hasSession()` - Check if valid session exists
  - `tokenBridge.getCachedUser()` - Get user info from secure store
  - `tokenBridge.clearTokens()` - Clear all tokens on logout
  - `tokenBridge.getTenantSlug()` - Get tenant identifier from session
- **Automatic refresh**: On 401, electron adapter automatically refreshes token using stored refresh token
- **Race condition protection**: Token epoch system ensures newer login wins over older

### 2. Tenant Isolation
- **Backend-derived**: Tenant identity derived from authenticated session, NOT from AI-generated content
- **X-Tenant-Slug header**: Automatically sent by electron adapter for all tenant-scoped requests (except auth paths)
- **Never trust local storage**: Branch/tenant ID never read from localStorage as authorization source
- **Super admin override**: Super admins can switch restaurants, which clears AI chat state

### 3. Branch Permissions
- Respected via existing `usePermissions` hook and permission strings
- AI tools only available if user has corresponding backend permissions
- Example: `sales.view` required for sales tools, `attendance.view` for attendance tools
- Unauthorized branch data never displayed (backend filters by user's accessible branches)

## AI Response Security

### 1. Untrusted Content Treatment
All AI-generated content is treated as untrusted:
- **No arbitrary HTML**: Never execute raw HTML from AI responses
- **Markdown sanitization**: If markdown is used, it's sanitized via `marked` with `sanitize: true` option
- **XSS prevention**: All user-generated and AI-generated text escaped before DOM insertion
- **Content Security Policy**: Meta tag `<meta http-equiv="Content-Security-Policy" content="default-src 'self' data: blob: chrome-extension:">` in index.html

### 2. Safe Rendering Components
Structured data from backend is rendered through verified components:
- `AiSalesSummaryCard` - Only renders known fields (totalSales, totalOrders, etc.)
- `AiAttendanceSummaryCard` - Only renders known fields (presentCount, absentCount, etc.)
- `AiKotStatusCard` - Only renders known fields (pendingCount, preparingCount, etc.)
- Generic fallback: Unknown fields rendered as plain text in `<p>` tags, not as HTML

### 3. prohibited Content
The following are strictly prohibited in AI responses and will be blocked/sanitized:
- `javascript:` URLs
- `<script>` tags
- `eval()` calls
- Shell command references
- SQL injection patterns
- Provider API key exposure
- Other restaurant's financial data

## Tenant & Branch Security

### 1. Restaurant Switching
On account/restaurant switch:
- AI conversation state is cleared
- No previous restaurant's conversation history displayed
- New tenant context established from authenticated session
- Old chat state not persisted or accessible

### 2. Branch Filtering
- Users only see data for branches they have permission to access
- Backend enforces branch-level ACLs
- UI filters show only accessible branches (super admin sees all)
- Attempts to access another branch's data result in 403 Forbidden

### 3. Role-Based Access
- **Owner/Manager**: Full AI tool access (sales, inventory, attendance, KOT)
- **Staff**: Limited tools (may view own section data only)
- **Super Admin**: All tools + tenant/branch switching + usage limit management
- Access controlled via backend; UI reflects available tools only

## Data Privacy

### 1. Conversation Content
- Stored on backend only (not in localStorage)
- Encrypted at rest via backend encryption
- Cleared on logout/account switching
- No sensitive financial figures exposed in error telemetry

### 2. Logging
- API requests logged without sensitive data
- Error telemetry strips tenant IDs, financial figures
- Only error codes, messages (non-sensitive), and request paths logged
- No provider credentials in logs

### 3. Offline Behavior
- When offline: Show "AI Assistant requires an internet connection"
- No live data requested when offline
- Unsbd draft preserved (message text, not backend data)
- Never fabricate live sales, stock, or attendance information

## Security Checklist

### ✅ Implemented
- [x] JWT tokens via Electron secure bridge
- [x] Automatic token refresh on 401
- [x] Tenant slug from authenticated session
- [x] Branch permission enforcement
- [x] AI responses treated as untrusted
- [x] No arbitrary HTML execution
- [x] XSS prevention (text escaping)
- [x] No provider keys in bundles
- [x] Conversation cleared on logout
- [x] Offline indicator and behavior
- [x] Tenant switching clears chat state
- [x] Rate limit handling (429)
- [x] Safe error telemetry (no sensitive data)
- [x] Input sanitization before sending to API
- [x] Branch isolation (backend-enforced)

### ⚠️ Requires Backend Verification
- [ ] AI tool authorization (backend must enforce tool-level permissions)
- [ ] Usage limit enforcement (backend quota tracking)
- [ ] Branch-level financial data filtering
- [ ] Support ticket creation confirmation flow
- [ ] Hindi/Hinglish intent recognition (backend responsibility)

### ❌ Explicitly Avoided
- [ ] Frontend-only keyword parsing as AI substitute
- [ ] Hardcoded restaurant IDs
- [ ] Local storage as authorization source
- [ ] Provider credential exposure
- [ ] Automatic ticket creation without confirmation
- [ ] Bypassing backend authorization
- [ ] Caching sensitive financial data locally

## Security Testing

### Existing Test Coverage
All 92 existing tests pass, including:
- Electron IPC security tests (auth token forwarding)
- API error handling tests
- Permission/role tests
- Offline behavior tests

### Recommended Additional Tests
- AI API error boundary tests
- Token expiration and refresh flow
- Branch switching chat state clearing
- Cross-restaurant conversation isolation
- Markdown sanitization tests
- Usage limit reach scenarios

## Compliance

### Data Protection
- GDPR: No personal data sent to AI except what's necessary for context
- PCI: No credit card or payment data transmitted through AI channels
- HIPAA: No patient/employee health information via AI assistant

### Audit
- All AI API calls logged with user ID, timestamp, tool name (not message content)
- Conversation access audited per-tenant
- Failed auth attempts tracked (same as other app features)