import type { HTMLAttributes, ReactNode } from "react";

export interface SwarmImageRevealProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  priority?: number;
  group?: string;
}

export function SwarmImageReveal({
  children,
  priority = 5,
  group,
  ...rest
}: SwarmImageRevealProps) {
  return (
    <div
      data-swarm=""
      data-swarm-type="image"
      data-swarm-priority={priority}
      data-swarm-animation="aperture"
      data-swarm-group={group}
      {...rest}
    >
      {children}
    </div>
  );
}
