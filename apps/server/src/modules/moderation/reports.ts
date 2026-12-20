import type pg from 'pg';
import type { EvidenceSource, ReportContext } from '@iubat-strangers/shared';
import type { BufferedMessage } from '../rooms/ramBuffer.js';

export interface CreateReportInput {
  reporterId: string;
  reportedId: string;
  context: ReportContext;
  reason: string;
  note?: string;
  evidence: BufferedMessage[];
  evidenceSource: EvidenceSource;
}

export interface ReportRecord extends CreateReportInput {
  id: string;
  createdAt: string;
}

export interface ReportStore {
  createReport(input: CreateReportInput): Promise<{ id: string }>;
}

export function createPgReportStore(db: pg.Pool): ReportStore {
  return {
    async createReport(input: CreateReportInput) {
      const result = await db.query<{ id: string }>(
        `INSERT INTO reports (reporter_id, reported_id, context, reason, note, evidence, evidence_source, status)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, 'open')
         RETURNING id::text AS id`,
        [
          input.reporterId,
          input.reportedId,
          input.context,
          input.reason,
          input.note ?? null,
          JSON.stringify(input.evidence),
          input.evidenceSource,
        ],
      );
      const id = result.rows[0]?.id;
      if (!id) throw new Error('Failed to insert report');
      return { id };
    },
  };
}

export function createInMemoryReportStore() {
  const reports: ReportRecord[] = [];
  let seq = 0;

  const store: ReportStore = {
    async createReport(input: CreateReportInput) {
      seq += 1;
      const id = String(seq);
      reports.push({
        ...input,
        id,
        createdAt: new Date().toISOString(),
      });
      return { id };
    },
  };

  return { store, reports };
}
