import mongoose from 'mongoose';
import { fileSchema } from './Project.js';

// A snapshot of all of a project's files. Every AI change, manual save or
// restore makes one, so the user can always roll back. Kept in its own
// collection so loading a project doesn't drag every old copy along with it.
const versionSchema = new mongoose.Schema(
  {
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    files: { type: [fileSchema], required: true },
    label: { type: String, required: true, maxlength: 200 },
    source: { type: String, enum: ['ai', 'manual', 'restore'], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const Version = mongoose.model('Version', versionSchema);
