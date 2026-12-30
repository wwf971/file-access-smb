import { MessageBar } from '@wwf971/react-comp-misc'
import './SmbImagePreview.css'

export type SmbImagePreviewMessageState = {
  status: 'idle' | 'loading' | 'success' | 'error' | 'info'
  messageText: string
}

export type SmbImagePreviewData = {
  titleText?: string
  subtitleText?: string
  imageUrl: string
  messageState?: SmbImagePreviewMessageState
}

export type SmbImagePreviewConfig = {
  isBusy?: boolean
  isCloseVisible?: boolean
  isDismissVisible?: boolean
  layoutMode?: 'inline' | 'overlay'
  emptyMessageText?: string
}

export type SmbImagePreviewProps = {
  data: SmbImagePreviewData
  config?: SmbImagePreviewConfig
  onEvent?: (eventType: string, eventData?: Record<string, unknown>) => void
}

const SmbImagePreview = ({ data, config, onEvent }: SmbImagePreviewProps) => {
  const isBusy = config?.isBusy === true
  const isCloseVisible = config?.isCloseVisible === true
  const isDismissVisible = config?.isDismissVisible !== false
  const layoutMode = config?.layoutMode === 'overlay' ? 'overlay' : 'inline'
  const messageState = data.messageState || { status: 'idle', messageText: '' }

  return (
    <div className={`smb-image-preview-root is-${layoutMode}`}>
      {(data.titleText || data.subtitleText || isCloseVisible) ? (
        <div className="smb-image-preview-head">
          <div className="smb-image-preview-title-wrap">
            {data.titleText ? <div className="smb-image-preview-title">{data.titleText}</div> : null}
            {data.subtitleText ? <div className="smb-image-preview-subtitle">{data.subtitleText}</div> : null}
          </div>
          {isCloseVisible ? (
            <button
              type="button"
              className="smb-image-preview-btn"
              disabled={isBusy}
              onClick={() => onEvent?.('closeRequest')}
            >
              close
            </button>
          ) : null}
        </div>
      ) : null}
      <MessageBar
        data={{
          messageState,
          idleText: config?.emptyMessageText || 'ready',
        }}
        config={{
          isBusy,
          isOneLine: true,
          isPersistent: true,
          heightSize: 'sm',
        }}
        onEvent={(eventType, eventData) => {
          if (eventType !== 'dismissMessageRequest' || isDismissVisible) {
            onEvent?.(eventType, eventData)
          }
        }}
      />
      <div className="smb-image-preview-body">
        {data.imageUrl ? (
          <img className="smb-image-preview-image" src={data.imageUrl} alt={data.titleText || data.subtitleText || 'preview'} />
        ) : (
          <div className="smb-image-preview-empty">{isBusy ? 'loading image' : 'no image loaded'}</div>
        )}
      </div>
    </div>
  )
}

export function isSmbImageFileName(fileName: string) {
  return /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(`${fileName || ''}`)
}

export default SmbImagePreview
