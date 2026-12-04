import dotenv from "dotenv";
import path from "path";
import bcrypt from "bcryptjs";
import { PrismaClient, Role } from "@prisma/client";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

const prisma = new PrismaClient();

async function main() {
  const category = await prisma.category.upsert({
    where: { slug: "electronics" },
    update: {},
    create: {
      name: "Electronics",
      slug: "electronics"
    }
  });

  const email = "seller@marketsphere.local";
  const passwordHash = await bcrypt.hash("SellerDemo@12345", 12);

  const seller = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      name: "Demo Seller",
      email,
      passwordHash,
      role: Role.SELLER,
      seller: {
        create: {
          storeName: "Demo Electronics Store",
          status: "APPROVED"
        }
      }
    }
  });

  const product = await prisma.product.upsert({
    where: { slug: "demo-wireless-headphones" },
    update: {},
    create: {
      sellerId: seller.id,
      categoryId: category.id,
      title: "Demo Wireless Headphones",
      slug: "demo-wireless-headphones",
      description: "Synthetic demonstration product.",
      status: "ACTIVE",
      variants: {
        create: {
          sku: "MS-HEADPHONES-001",
          name: "Black",
          price: 1499,
          inventory: {
            create: { quantity: 1 }
          }
        }
      }
    }
  });

  console.log({
    category: category.name,
    seller: seller.email,
    product: product.title
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
