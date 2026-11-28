import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const main = async () => {
  const hashedPassword = await bcrypt.hash("Maryham@1", 12);

  const admin = await prisma.admin.upsert({
    where: {
      email: "maryham4real@gmail.com",
    },
    update: {
      role: "SUPER_ADMIN",
    },
    create: {
      name: "Mariam olayiwola",
      email: "maryham4real@gmail.com",
      password: hashedPassword,
      role: "SUPER_ADMIN",
    },
  });

  console.log("SUPER_ADMIN created:", {
    id: admin.id,
    name: admin.name,
    email: admin.email,
    role: admin.role,
  });
};

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
