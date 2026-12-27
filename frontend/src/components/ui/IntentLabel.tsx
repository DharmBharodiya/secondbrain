import { intentDetails, type Intent } from "../../lib/intents";

export default function IntentLabel({ intent }: { intent: Intent }) {
  const { label, Icon } = intentDetails[intent];
  return <span className="inline-flex w-fit items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-xs text-orange-900">
    <Icon size={12} aria-hidden="true" /><span className="sr-only">Intent: </span>{label}
  </span>;
}
