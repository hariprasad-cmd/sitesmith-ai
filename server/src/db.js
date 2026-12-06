import mongoose from 'mongoose';
import { config } from './config.js';

export async function connectDB(uri = config.mongoUri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  if (!config.isTest) console.log(`[db] connected to ${mongoose.connection.name}`);
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
