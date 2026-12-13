import { ShellUiNote } from '@/features/shell/ui/shell-ui-note'
import type { ToolsActionStatus } from '@/features/tools/ui/tools-ui-action-card'

export function ToolsUiStatusAlert({ description, status, title }: ToolsActionStatus) {
  return (
    <ShellUiNote title={title} tone={status}>
      {description}
    </ShellUiNote>
  )
}
