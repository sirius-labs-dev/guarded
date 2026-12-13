import { cn } from 'heroui-native/utils'
import type { PropsWithChildren } from 'react'
import { ScrollView } from 'react-native'

/** A scrolling screen: the page colour, the edge padding and the rhythm between blocks. */
export function ShellUiPage({
  centered,
  children,
  contentContainerClassName,
}: PropsWithChildren<{ centered?: boolean; contentContainerClassName?: string }>) {
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName={cn(
        'grow gap-6 px-5 pb-10 pt-3',
        centered && 'justify-center',
        contentContainerClassName,
      )}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  )
}
