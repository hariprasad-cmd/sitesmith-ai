import mongoose from 'mongoose';

// One row per AI job that was allowed to start (first build or chat edit).
// The daily AI quota counts these rows, so a job counts even if it fails, and
// deleting a project doesn't give quota back. Rows expire after two days.
const aiJobSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    kind: { type: String, enum: ['generate', 'chat'], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

aiJobSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2 * 24 * 60 * 60 });

export const AiJob = mongoose.model('AiJob', aiJobSchema);
