export type UpdateLabel = 'New' | 'Better' | 'Fix' | 'Safety' | 'Privacy';

export interface UpdateItem {
  label: UpdateLabel;
  title: string;
  body: string;
  tip?: string;
}

export interface UpdateRelease {
  date: string;
  items: UpdateItem[];
}

export const LAST_SEEN_UPDATE_KEY = 'iubat_strangers_last_seen_update';

export const UPDATES: UpdateRelease[] = [
  {
    date: '2026-12-21',
    items: [
      {
        label: 'New',
        title: 'Release 1: Anonymous IUBAT Stranger Chat',
        body: 'You can now pair with another online student for a live, text-only one-to-one chat with typing indicators, Seen receipts, and a two-step Next button.',
        tip: 'Click Next once to check ("Sure?"), then click again within 3 seconds to move on.',
      },
      {
        label: 'Safety',
        title: 'Word Filter, Reporting, and Blocking',
        body: 'Offensive messages are automatically flagged and blurred for the receiver with a tap-to-view toggle. You can also report or block a stranger directly from the chat menu.',
      },
      {
        label: 'Privacy',
        title: 'Zero History for Stranger Chats',
        body: 'Stranger chat messages are never saved in our database. Only a reported chat keeps up to the last 30 messages so moderators can review it.',
      },
    ],
  },
];

export const LATEST_UPDATE_DATE = UPDATES[0]?.date ?? '';
