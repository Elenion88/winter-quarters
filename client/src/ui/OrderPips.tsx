interface OrderPipsProps {
  readonly used: number;
  readonly cap: number;
  readonly canLock: boolean;
  readonly onLock: () => void;
  readonly onUndo: () => void;
}

export function OrderPips(props: OrderPipsProps) {
  const remaining = Math.max(0, props.cap - props.used);
  if (props.canLock || remaining === 0) {
    return (
      <div className="order-pips lock-ready">
        <button type="button" className="lock-in" onClick={props.onLock}>
          Lock In Orders
        </button>
        <button type="button" className="undo-btn" onClick={props.onUndo}>
          Undo
        </button>
      </div>
    );
  }
  return (
    <div className="order-pips">
      <div className="pip-row" aria-label={`${remaining} of ${props.cap} orders remaining`}>
        {Array.from({ length: props.cap }, (_, i) => (
          <span
            key={i}
            className={i < props.used ? "wax-seal used" : "wax-seal"}
            title={i < props.used ? "Order spent" : "Order available"}
          />
        ))}
      </div>
      <span className="pip-label">
        {remaining}/{props.cap} orders
      </span>
      <button type="button" className="undo-btn" onClick={props.onUndo}>
        Undo
      </button>
      <button type="button" className="lock-in subtle" onClick={props.onLock}>
        Lock In
      </button>
    </div>
  );
}
