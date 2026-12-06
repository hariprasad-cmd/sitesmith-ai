import mongoose from 'mongoose';
import { filesToMap } from '../lib/files.js';
import { scanFiles } from '../security/scanner.js';

// One chat bubble in the builder's agent panel.
const messageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    kind: { type: String, enum: ['text', 'plan', 'error'], default: 'text' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// A single source file of the generated React project, e.g. { path: '/components/Hero.js', content: '...' }.
// Stored as an array (not an object keyed by path) because MongoDB/Mongoose
// don't allow dots in keys, and every path has one ("App.js").
export const fileSchema = new mongoose.Schema(
  {
    path: { type: String, required: true },
    content: { type: String, default: '' },
  },
  { _id: false },
);

// What the AI planned to build: shown as a checklist while files are written.
const plannedFileSchema = new mongoose.Schema(
  {
    path: { type: String, required: true },
    description: { type: String, default: '' },
  },
  { _id: false },
);

const projectSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    initialPrompt: { type: String, required: true, maxlength: 2000 },
    description: { type: String, default: '' },
    // The current website: a small React project (App.js, styles.css, components/*.js).
    files: { type: [fileSchema], default: [] },
    plan: { type: [plannedFileSchema], default: [] },
    generatedPaths: { type: [String], default: [] }, // progress while generating
    version: { type: Number, default: 0 }, // +1 on every saved change (shown as v1, v2 ...)
    // pending -> generating -> ready (or error). "generating" works as a lock so
    // two AI jobs can never write to the same project at once.
    status: {
      type: String,
      enum: ['pending', 'generating', 'ready', 'error'],
      default: 'pending',
    },
    generatingSince: { type: Date, default: null },
    lastError: { type: String, default: null },
    messages: { type: [messageSchema], default: [] },
    isPublished: { type: Boolean, default: false },
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// The API sends files as { '/App.js': '...', ... }, which is easier for the client.
projectSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    if (Array.isArray(ret.files)) {
      ret.files = filesToMap(ret.files);
      // Fresh security report with every response (the scan is fast regex work).
      ret.security = scanFiles(ret.files);
    }
    return ret;
  },
});

projectSchema.methods.fileMap = function fileMap() {
  return filesToMap(this.files);
};

projectSchema.virtual('hasFiles').get(function hasFiles() {
  return this.files?.some((f) => f.path === '/App.js');
});

export const Project = mongoose.model('Project', projectSchema);
