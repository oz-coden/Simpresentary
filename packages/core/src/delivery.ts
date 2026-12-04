import { integer } from "./value.js";
export interface DeliveryToken {
  epoch: number;
  generation: number;
}
/** Runtime scheduler and future Host responses share an exact epoch/run comparison. */
export function deliveryMatches(received: DeliveryToken, current: DeliveryToken): boolean {
  for (const n of [received.epoch, received.generation, current.epoch, current.generation])
    integer(n);
  return received.epoch === current.epoch && received.generation === current.generation;
}
