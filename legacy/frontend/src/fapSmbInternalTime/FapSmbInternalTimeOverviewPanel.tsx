import { observer } from 'mobx-react-lite'
import { KeyValues, SpinningCircle } from '@wwf971/react-comp-misc'
import { appStore } from '../store/appStore'
import { fapSmbInternalTimeStore } from '../store/fapSmbInternalTimeStore'

const FapSmbInternalTimeOverviewPanel = observer(() => {
  return (
    <div className="panel-root internal-time-panel-root">
      <div className="panel-title">FAP SMB Internal Time</div>
      <div className="internal-time-summary">
        Managed files use the time prefix in each file name for ordering and physical folder placement.
        Physical paths stay internal to the service.
      </div>
      <div className="panel-row">
        <button
          type="button"
          className="main-btn"
          disabled={fapSmbInternalTimeStore.isSaving || !fapSmbInternalTimeStore.canWrite}
          onClick={async () => {
            const result = await fapSmbInternalTimeStore.requestCreateOne()
            if (result.code === 0 && fapSmbInternalTimeStore.selectedId) {
              appStore.selectFapSmbInternalTime(fapSmbInternalTimeStore.selectedId, 'config')
            }
          }}
        >
          {fapSmbInternalTimeStore.isSaving ? <SpinningCircle width={12} height={12} /> : null}
          create time access point
        </button>
        <button
          type="button"
          className="main-btn"
          disabled={fapSmbInternalTimeStore.isListLoading}
          onClick={() => {
            void fapSmbInternalTimeStore.requestLoadList()
          }}
        >
          reload
        </button>
      </div>
      <div className="kv-wrap">
        <KeyValues
          data={{
            rows: [
              { key: 'type', value: 'smb/internal/time' },
              { key: 'count', value: String(fapSmbInternalTimeStore.items.length) },
              { key: 'time format', value: 'YYYYMMDD_HHMMSScc+HH' },
            ],
          }}
          config={{ isEditable: false }}
        />
      </div>
      {fapSmbInternalTimeStore.errorText ? (
        <div className="error-box">{fapSmbInternalTimeStore.errorText}</div>
      ) : null}
    </div>
  )
})

export default FapSmbInternalTimeOverviewPanel
