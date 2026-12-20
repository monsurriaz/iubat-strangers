import crypto from 'node:crypto';
import { RoomRamBuffer } from './ramBuffer.js';

export interface StrangerParticipant {
  userId: string;
  socketId: string;
}

export interface StrangerRoom {
  roomId: string;
  a: StrangerParticipant;
  b: StrangerParticipant;
  createdAt: number;
  lastMsgSeq: number;
  ramBuffer: RoomRamBuffer;
}

/**
 * In-memory registry of active stranger chat rooms.
 * Never persists or logs any message bodies.
 */
export class StrangerRoomManager {
  private readonly roomsById = new Map<string, StrangerRoom>();
  private readonly roomIdByUserId = new Map<string, string>();
  private readonly roomIdBySocketId = new Map<string, string>();

  createRoom(
    a: StrangerParticipant,
    b: StrangerParticipant,
    now = Date.now(),
    bufferSize = 30,
  ): StrangerRoom {
    const roomId = crypto.randomUUID();
    const room: StrangerRoom = {
      roomId,
      a,
      b,
      createdAt: now,
      lastMsgSeq: 0,
      ramBuffer: new RoomRamBuffer(bufferSize),
    };

    this.roomsById.set(roomId, room);
    this.roomIdByUserId.set(a.userId, roomId);
    this.roomIdByUserId.set(b.userId, roomId);
    this.roomIdBySocketId.set(a.socketId, roomId);
    this.roomIdBySocketId.set(b.socketId, roomId);
    return room;
  }

  getById(roomId: string): StrangerRoom | null {
    return this.roomsById.get(roomId) ?? null;
  }

  getByUserId(userId: string): StrangerRoom | null {
    const roomId = this.roomIdByUserId.get(userId);
    return roomId ? (this.roomsById.get(roomId) ?? null) : null;
  }

  getBySocketId(socketId: string): StrangerRoom | null {
    const roomId = this.roomIdBySocketId.get(socketId);
    return roomId ? (this.roomsById.get(roomId) ?? null) : null;
  }

  getPartner(room: StrangerRoom, userId: string): StrangerParticipant | null {
    if (room.a.userId === userId) return room.b;
    if (room.b.userId === userId) return room.a;
    return null;
  }

  nextMessageId(room: StrangerRoom): string {
    room.lastMsgSeq += 1;
    return `${room.roomId}:${room.lastMsgSeq}`;
  }

  destroyRoom(roomId: string): StrangerRoom | null {
    const room = this.roomsById.get(roomId);
    if (!room) return null;

    this.roomsById.delete(roomId);
    if (this.roomIdByUserId.get(room.a.userId) === roomId) {
      this.roomIdByUserId.delete(room.a.userId);
    }
    if (this.roomIdByUserId.get(room.b.userId) === roomId) {
      this.roomIdByUserId.delete(room.b.userId);
    }
    if (this.roomIdBySocketId.get(room.a.socketId) === roomId) {
      this.roomIdBySocketId.delete(room.a.socketId);
    }
    if (this.roomIdBySocketId.get(room.b.socketId) === roomId) {
      this.roomIdBySocketId.delete(room.b.socketId);
    }
    return room;
  }

  count(): number {
    return this.roomsById.size;
  }
}
