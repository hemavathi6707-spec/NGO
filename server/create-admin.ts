import "dotenv/config";
import mongoose, { Schema } from "mongoose";
import bcrypt from "bcryptjs";
import { z } from "zod";

const config = z.object({
  MONGODB_URI: z.string().min(1),
  ADMIN_NAME: z.string().trim().min(2).max(100),
  ADMIN_EMAIL: z.string().email().max(254),
  ADMIN_PASSWORD: z.string().min(10).max(128),
}).safeParse(process.env);

if (!config.success) {
  console.error("Set MONGODB_URI, ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD (10+ characters) before running this command.");
  process.exitCode = 1;
} else {
  const UserModel = mongoose.model("VolunteerUser", new Schema({
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ["admin", "volunteer"], default: "volunteer" },
    phone: { type: String, default: "" },
    skills: { type: [String], default: [] },
    availability: { type: String, default: "" },
  }, { timestamps: true }));

  const createAdmin = async () => {
    await mongoose.connect(config.data.MONGODB_URI);
    const email = config.data.ADMIN_EMAIL.toLowerCase();
    if (await UserModel.exists({ email })) throw new Error(`An account already exists for ${email}.`);
    await UserModel.create({
      name: config.data.ADMIN_NAME,
      email,
      passwordHash: await bcrypt.hash(config.data.ADMIN_PASSWORD, 12),
      role: "admin",
    });
    console.log(`Admin account created for ${email}.`);
  };
  void createAdmin().catch((error: unknown) => {
    console.error("Could not create admin:", error);
    process.exitCode = 1;
  }).finally(async () => mongoose.disconnect());
}
