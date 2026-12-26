import type { HTMLAttributes, ReactNode } from "react";

export interface SwarmButtonRevealProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  priority?: number;
  group?: string;
}

export function SwarmButtonReveal({
  children,
  priority = 3,
  group,
  ...rest
}: SwarmButtonRevealProps) {
  return (
    <div
      data-swarm=""
      data-swarm-type="button"
      data-swarm-priority={priority}
      data-swarm-animation="build"
      data-swarm-group={group}
      {...rest}
    >
      {children}
    </div>
  );
}
