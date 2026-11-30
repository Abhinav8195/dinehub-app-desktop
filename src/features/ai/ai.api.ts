import apiClient, { unwrap } from '@/api/client'
import type { ApiResponse } from '@/api/types/common'

export interface AiSuggestedQuestion {
  label: string
  description?: string
  tool?: string
}

export interface AiUsageLimits {
  enabled: boolean
  quota: number | null
  remaining: number | null
  resetAt: string | null
  message?: string
}

export interface AiChatResult {
  conversationId: string
  answer: string
  tool: string | null
  data: Record<string, unknown> | null
}

export interface AiConversationSummary {
  id: string
  title: string | null
  createdAt: string
  lastUsedAt: string
}

const chat = (body: { message: string; conversationId?: string }) =>
  unwrap(apiClient.post<ApiResponse<AiChatResult>>('/ai/assistant/chat', body))

export const aiApi = {
  chat,
  conversations: () => unwrap(apiClient.get<ApiResponse<AiConversationSummary[]>>('/ai/assistant/conversations')),
  conversation: (id: string) => unwrap(apiClient.get<ApiResponse<{ id: string; messages: Array<{ id: string; role: string; content: string | null; createdAt: string; structuredData?: Record<string, unknown> | null }> }>>(`/ai/assistant/conversations/${id}`)),
  remove: (id: string) => unwrap(apiClient.delete<ApiResponse<{ deleted: boolean }>>(`/ai/assistant/conversations/${id}`)),
  usage: () => unwrap(apiClient.get<ApiResponse<AiUsageLimits>>('/ai/assistant/usage')),
  suggestions: () => unwrap(apiClient.get<ApiResponse<{ questions: AiSuggestedQuestion[] }>>('/ai/assistant/suggestions')),
}

export default aiApi
