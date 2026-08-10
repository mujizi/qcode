import { cloneElement, isValidElement, useId, type LabelHTMLAttributes, type ReactElement, type ReactNode } from "react";

interface FieldProps extends LabelHTMLAttributes<HTMLLabelElement> {
  label: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}

export function Field({ label, description, children, className = "", ...props }: FieldProps) {
  const descriptionId = useId();
  let describedChild = children;
  if (description && isValidElement(children)) {
    const child = children as ReactElement<{ "aria-describedby"?: string }>;
    describedChild = cloneElement(child, {
      "aria-describedby": [child.props["aria-describedby"], descriptionId].filter(Boolean).join(" ")
    });
  }
  return (
    <label className={`ui-field${className ? ` ${className}` : ""}`} {...props}>
      <span className="ui-field-label">{label}</span>
      {describedChild}
      {description && <small className="ui-field-description" id={descriptionId}>{description}</small>}
    </label>
  );
}
