import { classes } from "@/utils/react";
import Markdown from "../Markdown";

interface CheckboxInputProps {
  name: string;
  value: boolean;
  setValue: (value: boolean) => void;
  label: string | null;
  labelSize?: "base" | "sm";
  /** A line under the label, in smaller text */
  description?: string | null;
}

export default function CheckboxInput({
  name,
  value,
  setValue,
  label,
  labelSize = "base",
  description,
}: CheckboxInputProps) {
  const proseClass = {
    base: "prose-base",
    sm: "prose-sm",
  }[labelSize];

  const box = (
    <div className="flex items-center gap-2">
      <input
        id={name}
        aria-describedby={
          description
            ? `${name}-description ${name}-hint`
            : `${name}-description`
        }
        name={name}
        type="checkbox"
        className="h-4 w-4 cursor-pointer rounded-sm border-slate-400 text-primary-600 checked:border-transparent focus:ring-primary-600"
        checked={value}
        onChange={(event) => setValue(event.target.checked)}
      />
      <label
        id={`${name}-description`}
        htmlFor={name}
        className="cursor-pointer"
      >
        <Markdown
          className={classes("prose prose-primary", proseClass)}
          newTabs="all"
        >
          {label}
        </Markdown>
      </label>
    </div>
  );
  if (!description) return box;
  return (
    <div>
      {box}
      <p id={`${name}-hint`} className="mt-1 ml-6 text-xs text-slate-500">
        {description}
      </p>
    </div>
  );
}
