interface ConfirmDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly body: string;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  if (!props.open) return null;
  return (
    <div className="confirm-overlay" role="dialog" aria-modal="true" aria-label={props.title}>
      <div className="confirm-card">
        <h2>{props.title}</h2>
        <p>{props.body}</p>
        <div className="confirm-actions">
          <button type="button" className="choice" onClick={props.onCancel}>
            {props.cancelLabel ?? "Stay"}
          </button>
          <button type="button" className="start-campaign" onClick={props.onConfirm}>
            {props.confirmLabel ?? "Leave"}
          </button>
        </div>
      </div>
    </div>
  );
}
