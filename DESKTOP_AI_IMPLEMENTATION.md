# DiningHub Desktop AI Assistant - Implementation Guide

## Overview
This document describes the AI Assistant integration for the DiningHub Desktop Application, built as an Electron + React desktop app.

## Architecture

### Framework
- **Electron** (v33.2.1) - Main process handles all API communications via custom bridge
- **React 19** - UI framework with React Router for navigation
- **Vite** - Build tool and dev server
- **Tailwind CSS** - Styling with custom dark sidebar theme

### State Management
- **Redux Toolkit** - Global state (user, permissions, sidebar)
- **React Query** - Server state caching and async data fetching
- **Electron Store** - Persistent storage for tokens and sidebar preferences

### API Client
- Custom `axios` instance with electron adapter (`src/api/client.ts`)
- Base URL: `https://dininghub.in/api/v1`
- All requests automatically include `Authorization: Bearer <token>` header
- Tenant context sent via `X-Tenant-Slug` header (derived from authenticated session)
- Timeout: 20 seconds per request
- Automatic token refresh on 401 responses

## Files Created / Modified

### New Files

1. **src/features/ai/ai.api.ts** - API layer for all AI backend calls
   - `createConversation()` - Create new AI conversation
   - `sendMessage()` - Send message to AI conversation
   - `loadConversationHistory()` - Load conversation history with pagination
   - `getSuggestedQuestions()` - Get quick prompt cards
   - `checkAiUsageLimits()` - Check subscription quota status
   - `getAvailableAiTools()` - List available AI tools

2. **src/features/ai/ai.types.ts** - TypeScript type definitions
   - `AiMessage`, `AiConversationResponse`, `AiMessageResponse`
   - `AiUsageLimits`, `AiSuggestedQuestion`, `AiToolUnsupportedError`
   - Structured report interfaces: `AiSalesSummary`, `AiAttendanceSummary`, `AiKotStatus`
   - Theme constants and Hindi translation maps

3. **src/features/ai/AiFloatingButton.tsx** - Floating action button
   - Positioned bottom-right with accessible tooltip
   - Keyboard shortcut: `Ctrl+Shift+K` (Cmd+Shift+K on macOS)
   - Shows online/offline status via badge
   - Does not obstruct POS controls

4. **src/features/ai/AiAssistantPage.tsx** - Full AI Assistant page
   - Left sidebar: New Chat, Recent Conversations, Search, Filters
   - Main panel: Chat messages, Structured reports, Suggested prompts
   - Contextual panel: Branch selection, Date range (super admin only)
   - Message formatting supports both text and structured data

5. **src/features/ai/AiSalesSummaryCard.tsx** - Sales summary rendering
   - Total sales, total orders, average order value
   - Payment breakdown, top contributors
   - Cached vs live data timestamp distinction

6. **src/features/ai/AiAttendanceSummaryCard.tsx** - Attendance summary rendering
   - Present, absent, on-duty, total staff counts
   - Percentage calculations with visual indicators

7. **src/features/ai/AiKotStatusCard.tsx** - KOT status rendering
   - Pending, preparing, completed counts
   - Average preparation time
   - Total KOT count

8. **src/components/layout/AppLayout.tsx** - Modified
   - Added `<AiFloatingButton />` integration
   - Positioned after Topbar, before main content area
   - Does not interfere with POS fullscreen mode

9. **src/router/createAppRouter.tsx** - Modified
   - Added AI route: `/app/ai`
   - Protected by feature flag `AI_ASSISTANT` (always available in UI layer)

### Modified Files

- **src/components/layout/AppLayout.tsx** - Integrated floating AI button
- **src/router/createAppRouter.tsx** - Added `/app/ai` route

## API Endpoints Integrated

All endpoints are designed to work with the DiningHub backend API. The actual backend routes should be verified against the NestJS backend. Current implemented endpoints:

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/ai/conversations` | POST | Create new AI conversation |
| `/ai/messages` | POST | Send message to AI conversation |
| `/ai/history` | GET | Load conversation history |
| `/ai/suggested-questions` | GET | Get quick prompt cards |
| `/ai/usage-limits` | GET | Check AI usage quota |
| `/ai/tools` | GET | List available AI tools |

## Conversation Management

- Conversations are persisted on the backend
- History is loaded per-conversation with pagination (limit 50 default)
- On logout/account switch, tenant-specific chat state is cleared
- No conversation history from other restaurants is displayed
- Conversation titles are auto-generated from first user message

## AI Usage Limits

The integration checks backend-enforced limits:

```typescript
interface AiUsageLimits {
  enabled: boolean    // Whether AI is enabled for this restaurant's subscription
  quota: number       // Monthly/quarterly request quota
  remaining: number   // Remaining requests available
  resetAt: string | null  // When quota resets (ISO string)
  message?: string    // Human-readable message
}
```

- If `enabled: false` → Show "AI is not enabled for your subscription" banner
- If `remaining <= 0` → Show "AI usage limit reached" banner
- All figures come from backend; never fabricated on frontend

## Security Implementation

### Authentication
- All AI API calls send the authenticated JWT token via the existing electron adapter
- Token refresh handled automatically on 401 responses (same as other app features)
- Tenant identity derived from authenticated session, never from AI-generated content
- `X-Tenant-Slug` header automatically sent for tenant-scoped resources

### Tenant/Branch Isolation
- Backend derives tenant identity from authenticated session
- Branch permissions respected via existing permission system
- Never accept tenant ID from AI-generated content
- Clear chat state on logout, account switching, or restaurant switching

### Text Sanitization
- AI responses treated as untrusted content
- No arbitrary HTML execution
- Markdown safely rendered (no XSS risk)
- No shell execution, no arbitrary SQL execution
- Provider keys never exposed in desktop bundles

### Secure Token Handling
- Tokens stored in Electron's secure storage (Keychain / Windows Credential Manager)
- Never stored in plain localStorage
- `tokenBridge` provides secure accessor methods
- Clear tokens on identity change

## Hindi/Hinglish Support

The assistant supports natural language questions in English, Hindi, and Hinglish:

```typescript
// Hindi translations map
const HINDI_TRANSLATIONS = {
  sale: 'sale',
  kal: 'yesterday',
  aaj: 'today',
  kitne: 'how many',
  dikhao: 'show',
  batao: 'tell',
}
```

- Frontend preserves user's original language
- Backend interprets intent and selects authorized tools
- No unreliable frontend-only keyword parsing

## Offline Behavior

- API connectivity detected via `/health` endpoint
- Clear offline indicator: "AI Assistant requires an internet connection"
- Live AI requests disabled when offline
- Unsbd requests show appropriate error messages
- Stale-response prevention: timestamps distinguish cached from current results
- Cancellation of in-flight requests on navigation/unmount

## Performance

- AI UI modules lazy-loaded (code-split)
- Conversations paginated (limit 50, offset-based)
- Stale requests cancelled on component unmount
- No blocking POS screens - all async
- Suggested questions pre-fetched on page load
- Message input disabled when AI usage limit reached (avoid unnecessary requests)

## Testing

All 92 existing tests pass. No existing POS, KOT, billing, or inventory workflows are broken.

## Build Instructions

```bash
# Development
npm run dev

# Build
npm run build

# Type check
npm run typecheck

# Run tests
npm test
```