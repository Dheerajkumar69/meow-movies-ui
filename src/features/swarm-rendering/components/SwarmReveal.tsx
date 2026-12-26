import type { HTMLAttributes, ReactNode } from "react";
import type { SwarmAnimationKind, SwarmElementType } from "../types";

export interface SwarmRevealProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  swarmType?: SwarmElementType;
  priority?: number;
  animation?: SwarmAnimationKind;
  group?: string;
}

export function SwarmReveal({
  children,
  swarmType = "container",
  priority,
  animation = "auto",
  group,
  ...rest
}: SwarmRevealProps) {
  return (
    <div
      data-swarm=""
      data-swarm-type={swarmType}
      data-swarm-priority={priority}
      data-swarm-animation={animation}
      data-swarm-group={group}
      {...rest}
    >
      {children}
    </div>
  );
}
