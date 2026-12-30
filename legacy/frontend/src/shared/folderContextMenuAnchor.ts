import type React from 'react'
import type { MenuAnchor } from '@wwf971/react-comp-misc'

export const getNativeMouseEvent = (event: unknown): MouseEvent | undefined => {
  if (event instanceof MouseEvent) {
    return event
  }
  return (event as React.MouseEvent | undefined)?.nativeEvent
}

export const getFolderRowContextMenuAnchor = (event: unknown): MenuAnchor | undefined => {
  const nativeEvent = getNativeMouseEvent(event)
  const eventCurrentTarget = (event as React.MouseEvent | undefined)?.currentTarget
  const rowElement = eventCurrentTarget instanceof Element
    ? eventCurrentTarget
    : (nativeEvent?.target instanceof Element ? nativeEvent.target.closest('[data-row-id]') : null)
  if (!rowElement || !nativeEvent) {
    return undefined
  }
  const initialRect = rowElement.getBoundingClientRect()
  const visibilityRoot = rowElement.closest('.folder-view-switcher-content.has-body-height')
  const offsetX = nativeEvent.clientX - initialRect.left
  const offsetY = nativeEvent.clientY - initialRect.top
  return {
    getRect: () => (rowElement.isConnected ? rowElement.getBoundingClientRect() : null),
    getTargetEl: () => (rowElement.isConnected ? rowElement : null),
    getVisibilityRoot: () => (visibilityRoot?.isConnected ? visibilityRoot : null),
    offsetX,
    offsetY,
  }
}
