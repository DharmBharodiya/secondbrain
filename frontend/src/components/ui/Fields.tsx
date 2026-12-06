import { useId, type ComponentProps } from "react";

export function Input({ label, ...props }: ComponentProps<"input"> & { label: string }) {
  const id = useId();
  return <><label className="sr-only" htmlFor={props.id ?? id}>{label}</label><input {...props} id={props.id ?? id} /></>;
}
export function Textarea({ label, ...props }: ComponentProps<"textarea"> & { label: string }) {
  const id = useId();
  return <><label className="sr-only" htmlFor={props.id ?? id}>{label}</label><textarea {...props} id={props.id ?? id} /></>;
}
export function Select({ label, ...props }: ComponentProps<"select"> & { label: string }) {
  const id = useId();
  return <><label className="sr-only" htmlFor={props.id ?? id}>{label}</label><select {...props} id={props.id ?? id} /></>;
}
