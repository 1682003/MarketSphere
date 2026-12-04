# MarketSphere - System Architecture

## 1. Overview

MarketSphere is a multi-vendor commerce platform built using a modular architecture.

The system contains four major components:

1. Next.js frontend
2. Express and TypeScript backend API
3. PostgreSQL database with Prisma ORM
4. Python FastAPI recommendation and pricing service

Redis is included as supporting infrastructure for caching and background processing.

## 2. High-Level Architecture

~~~mermaid
flowchart TB
    Customer[Customer / Seller / Admin]

    subgraph Frontend
        Web[Next.js Web Application]
    end

    subgraph Backend
        API[Express REST API]
        Auth[Authentication Middleware]
        Products[Product Routes]
        Orders[Order Routes]
        Payments[Payment Routes]
        Worker[Reservation Expiry Worker]
    end

    subgraph Data
        DB[(PostgreSQL)]
        Redis[(Redis)]
    end

    subgraph Intelligence
        Python[FastAPI Recommendation Service]
        Pricing[Pricing Engine]
        Recommendation[Recommendation Engine]
        Feed[Product Feed Normalization]
    end

    Customer --> Web
    Web --> API
    API --> Auth
    Auth --> Products
    Auth --> Orders
    Auth --> Payments
    Products --> DB
    Orders --> DB
    Payments --> DB
    Worker --> DB
    API -.-> Redis
    Web -.-> Python
    Python --> Pricing
    Python --> Recommendation
    Python --> Feed
~~~

## 3. Frontend

Technology:
- Next.js
- React
- TypeScript
- Tailwind CSS

Responsibilities:
- Display marketplace products
- User registration and login
- Shopping cart interface
- Customer account interface
- Communicate with backend APIs

Local development URL: http://localhost:3000

## 4. Backend API

Technology:
- Node.js
- Express
- TypeScript
- Prisma ORM

Responsibilities:
- Authentication and authorization
- Product management
- Inventory management
- Checkout and order creation
- Payment intent and webhook processing
- Inventory reservation expiry

Local development URL: http://localhost:4002

## 5. Database

PostgreSQL stores persistent application data.

Prisma ORM provides database access and migration management.

Main data entities include:
- User
- SellerProfile
- Category
- Product
- ProductVariant
- Inventory
- Cart
- CartItem
- Order
- OrderItem
- InventoryReservation
- Payment
- PaymentEvent
- RefreshToken

## 6. Recommendation and Pricing Service

Technology:
- Python
- FastAPI

Responsibilities:
- Product recommendation ranking
- Pricing calculations
- Product feed normalization

Local development URL: http://localhost:8002

Note: The recommendation service currently operates as a separate service. Live database integration has not yet been implemented.

## 7. Redis

Redis is included in the infrastructure for caching and background-job support.

The current application should not be considered fully Redis-integrated unless the relevant runtime workflows are verified.

## 8. Authentication and Authorization

The API uses JWT-based authentication.

Protected endpoints require a Bearer access token.

Role-based access control supports:
- CUSTOMER
- SELLER
- WAREHOUSE
- SUPPORT
- ADMIN

## 9. Order and Payment Workflow

1. Customer submits checkout request.
2. Backend validates requested products and quantities.
3. Inventory is reserved.
4. Order is created with pending payment status.
5. Payment intent is created.
6. Sandbox webhook reports payment result.
7. Successful payment confirms reservations.
8. Failed payment releases reservations.

## 10. Infrastructure and Ports

| Component | Local Port |
|---|---:|
| Frontend | 3000 |
| Backend API | 4002 |
| Recommendation Service | 8002 |
| PostgreSQL | 5435 |
| Redis | 6381 |

## 11. Deployment Considerations

Before production deployment:
- Configure HTTPS.
- Configure production environment variables.
- Restrict CORS origins.
- Use secure authentication cookie handling.
- Configure database backups.
- Integrate a real payment gateway.
- Add monitoring and centralized logging.
- Verify all services using production deployment tests.
