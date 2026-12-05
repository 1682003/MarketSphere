import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { randomBytes, createHash } from "crypto";
import { prisma } from "../database";
import { Role } from "@prisma/client";

const router = Router();

const REFRESH_TOKEN_DAYS = 30;

function getAccessToken(user: { id: string; role: Role }) {
  const secret = process.env.JWT_ACCESS_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error("JWT_ACCESS_SECRET must contain at least 32 characters");
  }

  return jwt.sign(
    { role: user.role },
    secret,
    { subject: user.id, expiresIn: "15m" }
  );
}

function hashRefreshToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function generateRefreshToken() {
  return randomBytes(48).toString("hex");
}

async function saveRefreshToken(userId: string, token: string) {
  const expiresAt = new Date(
    Date.now() + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000
  );

  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashRefreshToken(token),
      expiresAt
    }
  });

  return expiresAt;
}

router.post("/register", async (req, res, next) => {
  try {
    const input = z.object({
      name: z.string().min(2).max(80),
      email: z.string().email().max(150),
      password: z.string().min(8).max(100),
      role: z.enum(["CUSTOMER", "SELLER"]).optional()
    }).parse(req.body);

    const email = input.email.toLowerCase().trim();

    const existing = await prisma.user.findUnique({ where: { email } });

    if (existing) {
      return res.status(409).json({ error: "Email already registered" });
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    const role = (input.role ?? "CUSTOMER") as Role;

    const user = await prisma.user.create({
      data: {
        name: input.name,
        email,
        passwordHash,
        role,
        ...(role === "SELLER"
          ? { seller: { create: { storeName: `${input.name}'s Store` } } }
          : {})
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true
      }
    });

    return res.status(201).json({ user });
  } catch (error) {
    next(error);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const input = z.object({
      email: z.string().email(),
      password: z.string().min(1)
    }).parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: input.email.toLowerCase().trim() }
    });

    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const accessToken = getAccessToken(user);
    const refreshToken = generateRefreshToken();
    const refreshExpiresAt = await saveRefreshToken(user.id, refreshToken);

    return res.json({
      accessToken,
      refreshToken,
      tokenType: "Bearer",
      expiresIn: 900,
      refreshExpiresAt,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    });
  } catch (error) {
    next(error);
  }
});

router.post("/refresh", async (req, res, next) => {
  try {
    const input = z.object({
      refreshToken: z.string().min(32).max(200)
    }).parse(req.body);

    const tokenHash = hashRefreshToken(input.refreshToken);
    const newRefreshToken = generateRefreshToken();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true }
      });

      if (
        !existing ||
        existing.revokedAt ||
        existing.expiresAt <= new Date()
      ) {
        return null;
      }

      const revoked = await tx.refreshToken.updateMany({
        where: {
          id: existing.id,
          revokedAt: null,
          expiresAt: { gt: new Date() }
        },
        data: { revokedAt: new Date() }
      });

      if (revoked.count !== 1) return null;

      const expiresAt = new Date(
        Date.now() + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000
      );

      await tx.refreshToken.create({
        data: {
          userId: existing.userId,
          tokenHash: hashRefreshToken(newRefreshToken),
          expiresAt
        }
      });

      return {
        user: existing.user,
        expiresAt
      };
    });

    if (!result) {
      return res.status(401).json({
        error: "Refresh token is invalid, expired, or already used"
      });
    }

    return res.json({
      accessToken: getAccessToken(result.user),
      refreshToken: newRefreshToken,
      tokenType: "Bearer",
      expiresIn: 900,
      refreshExpiresAt: result.expiresAt
    });
  } catch (error) {
    next(error);
  }
});

router.post("/logout", async (req, res, next) => {
  try {
    const input = z.object({
      refreshToken: z.string().min(32).max(200)
    }).parse(req.body);

    await prisma.refreshToken.updateMany({
      where: {
        tokenHash: hashRefreshToken(input.refreshToken),
        revokedAt: null
      },
      data: { revokedAt: new Date() }
    });

    return res.json({ message: "Refresh session revoked successfully" });
  } catch (error) {
    next(error);
  }
});

export default router;
