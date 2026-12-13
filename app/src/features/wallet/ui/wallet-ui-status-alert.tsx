import { ShellUiNote } from '@/features/shell/ui/shell-ui-note'

type WalletUiStatusAlertProps = {
  description: string
  status: 'danger' | 'success'
  title: string
}

export function WalletUiStatusAlert({ description, status, title }: WalletUiStatusAlertProps) {
  return (
    <ShellUiNote title={title} tone={status}>
      {description}
    </ShellUiNote>
  )
}
