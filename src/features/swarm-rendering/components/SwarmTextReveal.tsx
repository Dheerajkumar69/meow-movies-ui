import type { HTMLAttributes, ReactNode } from "react";

export interface SwarmTextRevealProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  variant?: "heading" | "paragraph" | "text" | "badge";
  priority?: number;
  group?: string;
}

export function SwarmTextReveal({
  children,
  variant = "text",
  priority,
  group,
  ...rest
}: SwarmTextRevealProps) {
  return (
    <div
      data-swarm=""
      data-swarm-type={variant}
      data-swarm-priority={priority}
      data-swarm-animation={variant === "heading" ? "heading" : "write"}
      data-swarm-group={group}
      {...rest}
    >
      {children}
    </div>
  );
}
