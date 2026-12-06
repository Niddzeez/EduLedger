import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import { ClassModel } from "./models/Class.model";
import { SectionModel } from "./models/Section.model";
import { Student } from "./models/Student.model";

const STUDENTS = [
  ["Aarav", "Sharma"],
  ["Ananya", "Patel"],
  ["Vihaan", "Kumar"],
  ["Isha", "Singh"],
  ["Aditya", "Verma"],
  ["Diya", "Mehta"],
  ["Arjun", "Joshi"],
  ["Myra", "Gupta"],
  ["Kabir", "Rao"],
  ["Sara", "Nair"],
] as const;

async function seed(): Promise<void> {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not set");
  await mongoose.connect(process.env.MONGO_URI);

  const classDocument = await ClassModel.findOneAndUpdate(
    { ClassName: "5" },
    { $setOnInsert: { ClassName: "5" } },
    { upsert: true, new: true }
  ).lean();
  const classId = String(classDocument._id);

  const sectionDocument = await SectionModel.findOneAndUpdate(
    { classID: classId, name: "A" },
    { $setOnInsert: { classID: classId, name: "A" } },
    { upsert: true, new: true }
  ).lean();
  const sectionId = String(sectionDocument._id);

  const seeded = [];
  for (let index = 0; index < STUDENTS.length; index += 1) {
    const [firstName, lastName] = STUDENTS[index];
    const sequence = String(index + 1).padStart(2, "0");
    const email = `seed.class5a.${sequence}@example.test`;
    const student = await Student.findOneAndUpdate(
      { email },
      {
        $set: {
          firstName,
          lastName,
          gender: index % 2 === 0 ? "Male" : "Female",
          dateOfBirth: new Date(2015, index % 6, 10 + index),
          classID: classId,
          sectionID: sectionId,
          email,
          phoneNumber: `900000${String(index + 1).padStart(4, "0")}`,
          nationality: "Indian",
          status: "Active",
          guardianName: `${lastName} Guardian`,
          father: { name: `${lastName} Parent`, phone: `910000${String(index + 1).padStart(4, "0")}` },
          academic: { rollNumber: `5A-${sequence}` },
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    seeded.push({ id: String(student._id), name: `${firstName} ${lastName}`, rollNumber: `5A-${sequence}` });
  }

  console.log(JSON.stringify({ classId, sectionId, count: seeded.length, students: seeded }, null, 2));
  await mongoose.disconnect();
}

seed().catch(async (error) => {
  console.error("Failed to seed Class 5 Section A students:", error);
  await mongoose.disconnect();
  process.exitCode = 1;
});
