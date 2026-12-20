export interface BufferedMessage {
  id: string;
  senderId: string;
  text: string;
  flagged: boolean;
  at: string;
}

/**
 * Fixed-capacity per-room RAM ring buffer for report evidence (spec 13.4).
 * Lives only in process RAM and is destroyed when the room (and grace window) ends.
 */
export class RoomRamBuffer {
  private readonly items: BufferedMessage[] = [];

  constructor(private readonly maxSize: number) {}

  push(msg: BufferedMessage): void {
    if (this.maxSize <= 0) return;
    if (this.items.length >= this.maxSize) {
      this.items.shift();
    }
    this.items.push(msg);
  }

  snapshot(): BufferedMessage[] {
    return this.items.map((item) => ({ ...item }));
  }

  clear(): void {
    this.items.length = 0;
  }
}
