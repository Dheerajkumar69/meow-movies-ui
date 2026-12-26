import type { HTMLAttributes, ReactNode } from "react";

export interface SwarmCardRevealProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  priority?: number;
  group?: string;
}

export function SwarmCardReveal({ children, priority = 5, group, ...rest }: SwarmCardRevealProps) {
  return (
    <div
      data-swarm=""
      data-swarm-type="card"
      data-swarm-priority={priority}
      data-swarm-animation="draw"
      data-swarm-group={group}
      {...rest}
    >
      {children}
    </div>
  );
}
