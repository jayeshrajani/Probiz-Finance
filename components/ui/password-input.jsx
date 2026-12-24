import { useState } from "react";
import { Copy, Eye, EyeSlash } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const iconButton =
  "inline-flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40";

// `copyable` is for staff setting someone else's password; its text is English only, like the admin panel.
export function PasswordInput({ className, copyable = false, ...props }) {
  const t = useT();
  const [show, setShow] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(props.value);
      toast.success("Password copied");
    } catch {
      toast.error("Couldn't copy. Show the password and copy it by hand.");
    }
  }

  return (
    <span className="relative block">
      <Input {...props} type={show ? "text" : "password"} className={cn(copyable ? "pr-20" : "pr-12", className)} />
      <span className="absolute top-1/2 right-2 flex -translate-y-1/2">
        {copyable && (
          <button type="button" onClick={copy} disabled={!props.value} aria-label="Copy password" className={iconButton}>
            <Copy className="size-4" />
          </button>
        )}
        <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? t("Hide password") : t("Show password")} className={iconButton}>
          {show ? <EyeSlash className="size-4" /> : <Eye className="size-4" />}
        </button>
      </span>
    </span>
  );
}
