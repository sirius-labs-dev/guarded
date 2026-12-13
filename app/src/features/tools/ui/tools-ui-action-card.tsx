import { type ReactNode, useState } from 'react'

import { ShellUiButton } from '@/features/shell/ui/shell-ui-button'
import { ShellUiField } from '@/features/shell/ui/shell-ui-field'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { ToolsUiStatusAlert } from '@/features/tools/ui/tools-ui-status-alert'
import { formatError } from '@/features/wallet/util/format-error'

export type ToolsActionStatus = {
  description: string
  status: 'danger' | 'success'
  title: string
}

export function ToolsUiActionCard({
  actionLabel,
  defaultText,
  description,
  isLoading,
  onSubmit,
  renderExtra,
  title,
}: {
  actionLabel: string
  defaultText: string
  description: string
  isLoading: boolean
  onSubmit(text: string): Promise<ToolsActionStatus>
  renderExtra?: (text: string) => ReactNode
  title: string
}) {
  const [status, setStatus] = useState<ToolsActionStatus | null>(null)
  const [text, setText] = useState(defaultText)
  const submitDisabled = !text.trim() || isLoading

  return (
    <ShellUiSection label={title}>
      <ShellUiText variant="small">{description}</ShellUiText>
      {renderExtra?.(text)}
      <ShellUiField
        accessibilityLabel={`${title} text`}
        editable={!isLoading}
        onChangeText={setText}
        placeholder="Text"
        value={text}
      />
      {status ? <ToolsUiStatusAlert {...status} /> : null}
      <ShellUiButton
        disabled={submitDisabled}
        label={isLoading ? 'Working…' : actionLabel}
        onPress={() => {
          const value = text.trim()
          if (!value || isLoading) {
            return
          }

          setStatus(null)
          onSubmit(value)
            .then(setStatus)
            .catch((error: unknown) => {
              setStatus({
                description: formatError(error),
                status: 'danger',
                title: `${title} failed`,
              })
            })
        }}
      />
    </ShellUiSection>
  )
}
