import { useId, type KeyboardEventHandler, type ReactNode } from 'react'
import { Button, Group, IconButton, Select, Tooltip } from '@ddirori/ui'
import './studio-file-tools.css'

interface Action {
  id: string
  label: string
  text?: string
  icon: ReactNode
  action: () => void
  disabled?: boolean
  disabledReason?: string
  busy?: boolean
  hint?: string
  keyShortcuts?: string
}
interface Filter {
  label: string
  help?: string
  value: string
  options: readonly {value: string; label: string}[]
  onChange: (value: string) => void
}
interface Props {
  theme: 'light' | 'dark'
  onNavigationKeyDown?: KeyboardEventHandler<HTMLElement>
  fileActions: readonly Action[]
  editActions: readonly Action[]
  filters: readonly Filter[]
}

function ActionButton({action, descriptionId}: {action: Action; descriptionId?: string}) {
  const buttonProps = {
    'aria-keyshortcuts': action.keyShortcuts,
    'aria-disabled': descriptionId ? true : undefined,
    'aria-describedby': descriptionId,
    disabled: action.disabled && !descriptionId,
    busy: action.busy,
    onClick: action.disabled ? () => undefined : action.action
  }
  const button = action.text
    ? <Button {...buttonProps} kind="secondary" aria-label={action.label} title={action.hint}>
      <span className="studio-file-tools__button-content">
        <span className="studio-file-tools__button-icon">{action.icon}</span>
        <span>{action.text}</span>
      </span>
    </Button>
    : <IconButton {...buttonProps} label={action.label} title={action.hint}>{action.icon}</IconButton>
  return <Tooltip text={action.hint ?? action.label}>{button}</Tooltip>
}

// Presentation only: all enablement, commands and file ownership come from App.
export function StudioFileTools(props: Props) {
  const id = useId()
  const reasons = [...new Set(props.editActions.flatMap(action =>
    action.disabled && action.disabledReason ? [action.disabledReason] : []
  ))]
  const reasonId = (action: Action) => action.disabled && action.disabledReason
    ? `${id}-${reasons.indexOf(action.disabledReason)}-reason`
    : undefined
  return <section className="studio-file-tools ddirori" aria-label="파일 및 선택 도구"
    data-theme={props.theme} data-density="compact"
    onKeyDownCapture={event => {
      if(event.nativeEvent.isComposing || event.keyCode === 229) event.stopPropagation()
    }}
    onKeyDown={event => {
      props.onNavigationKeyDown?.(event)
      if(!event.ctrlKey && !event.metaKey && !event.altKey &&
        ((event.target as HTMLElement).closest('[role="combobox"]') || event.key === 'Enter' || event.key === ' ')) event.stopPropagation()
    }}>
    <Group label="파일 작업">
      {props.fileActions.map(action => <ActionButton key={action.id} action={action}/>)}
    </Group>
    <Group label="선택 편집">
      {props.editActions.map(action => <ActionButton key={action.id} action={action} descriptionId={reasonId(action)}/>)}
    </Group>
    <div className="studio-file-tools__filters">
      {props.filters.map(filter => <div className="studio-file-tools__filter" key={filter.label}>
        <Select label={filter.label} help={filter.help} options={filter.options} value={filter.value} onChange={filter.onChange}/>
      </div>)}
    </div>
    {reasons.map((reason, index) =>
      <p className="studio-file-tools__reason dd-help" key={reason} id={`${id}-${index}-reason`}>{reason}</p>
    )}
  </section>
}
