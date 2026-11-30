import { AiChatPanel } from './AiChatPanel'

export function AiAssistantPage() {
  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <h1 className="mb-3 text-xl font-semibold">AI Assistant</h1>
      <AiChatPanel full />
    </div>
  )
}
