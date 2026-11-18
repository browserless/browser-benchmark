import type { RunMetadata } from '../shared/results-schema.js';

/** Historical provenance reviews are retained in published data, not accepted as new input. */
export function reviewedPublicationMetadata(metadata: RunMetadata): RunMetadata {
  if (metadata.gitDirty !== false) {
    throw new Error('Publication requires clean source provenance; gitDirty is not confirmed false.');
  }
  if (metadata.provenanceReview !== undefined) {
    throw new Error('Caller-supplied provenanceReview is not permitted on clean runs.');
  }
  return metadata;
}
