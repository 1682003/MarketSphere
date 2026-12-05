# MarketSphere

Multi-Vendor Commerce, Inventory and Order Management Platform.

## 1. Project Overview

MarketSphere is a multi-vendor marketplace application designed to manage products, inventory, shopping carts, orders and payments.

The platform consists of:

- Next.js frontend application
- Express and TypeScript REST API
- PostgreSQL database
- Prisma ORM
- Redis infrastructure
- Python FastAPI recommendation service
- Inventory reservation and order management
- Sandbox payment workflow

## 2. Technology Stack

| Component | Technology |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL |
| ORM | Prisma |
| Infrastructure | Redis (available in Docker Compose) |
| Recommendation | Python, FastAPI |
| Validation | Zod |
| API Testing | Jest |
| Python Testing | Pytest |
| Containerization | Docker |

## 3. Project Structure

~~~text
MarketSphere/
|-- apps/
|   |-- api/
|   |   |-- prisma/
|   |   |-- src/
|   |   `-- tests/
|   `-- web/
|       `-- src/
|-- services/
|   `-- recommendation/
|       |-- app/
|       `-- tests/
|-- docs/
|-- postman/
|-- .github/
|   `-- workflows/
|-- docker-compose.yml
|-- .env.example
`-- README.md
~~~

## 4. Prerequisites

Install the following:

- Node.js 22 or later
- npm
- Python 3.12
- Docker Desktop
- Git

## 5. Environment Configuration

1. Clone the repository.
2. Create a local `.env` file using `.env.example`.
3. Configure database credentials, JWT secrets and payment webhook secret.
4. Configure the frontend API URL in `apps/web/.env.local`.
5. Never commit environment files containing secrets.

## 6. Start Database Infrastructure

From the project root:

~~~bash
docker compose up -d postgres redis
docker compose ps
~~~

PostgreSQL is configured on port 5435.

Redis is exposed on host port 6381 (container port 6379). The API connects internally using redis://redis:6379. Redis is available as infrastructure; the current reservation expiry worker uses a process-level interval rather than BullMQ.

## 7. Backend Setup

Open a terminal:

~~~bash
cd apps/api
npm install
npx prisma generate
npx prisma migrate deploy
npm run dev
~~~

Local API:

~~~text
http://localhost:4002
~~~

Health endpoint:

~~~text
GET /health
~~~

Database readiness endpoint:

~~~text
GET /ready
~~~

## 8. Frontend Setup

Open another terminal:

~~~bash
cd apps/web
npm install
npm run dev
~~~

Local frontend:

~~~text
http://localhost:3000 (direct development server)
~~~

Configure `NEXT_PUBLIC_API_URL` to point to the backend API.

For the Docker Compose deployment, the frontend is available at http://localhost:3002.

## 9. Python Recommendation Service

Open another terminal:

~~~bash
cd services/recommendation
python -m venv .venv
~~~

Windows activation:

~~~powershell
.\.venv\Scripts\Activate.ps1
~~~

Install dependencies:

~~~bash
pip install -r requirements.txt
~~~

Start the service:

~~~bash
uvicorn app.main:app --host 0.0.0.0 --port 8002
~~~

## 10. Database Migrations

Run from `apps/api`:

~~~bash
npx prisma generate
npx prisma migrate deploy
~~~

For development migrations:

~~~bash
npx prisma migrate dev
~~~

## 11. Testing

### Backend

~~~bash
cd apps/api
npm test -- --runInBand
~~~

### Frontend Production Build

~~~bash
cd apps/web
npm run build
~~~

### Python Tests

~~~bash
cd services/recommendation
python -m pytest tests -q
~~~

### API TypeScript Build

~~~bash
cd apps/api
npm run build
~~~

## 12. Main API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | API health |
| GET | `/ready` | Database readiness |
| POST | `/api/auth/register` | User registration |
| POST | `/api/auth/login` | User login |
| POST | `/api/auth/refresh` | Refresh token rotation |
| POST | `/api/auth/logout` | Revoke refresh token |
| GET | `/api/categories` | List categories |
| GET | `/api/products` | List products |
| POST | `/api/products` | Create product |
| GET | `/api/cart` | Get authenticated user's cart |
| PUT | `/api/cart/items` | Add or update cart items |
| DELETE | `/api/cart/items/:variantId` | Remove cart item |
| POST | `/api/orders/checkout` | Create order and reserve inventory |
| GET | `/api/orders/mine` | Customer order history |
| POST | `/api/payments/orders/:orderId/intent` | Create sandbox payment intent |
| POST | `/api/payments/webhooks/sandbox` | Process sandbox payment event |
| POST | `/api/refunds` | Request authorized refund |
| POST | `/api/sellers/apply` | Seller application |
| GET | `/api/warehouse/inventory` | Warehouse inventory |
| GET | `/api/warehouse/movements` | Inventory movement history |

Protected endpoints require authentication and appropriate role permissions.
## 13. Architecture and Technical Documentation

Additional documentation:

- `docs/architecture.md` - System architecture
- `docs/database-er.md` - Database entity relationships
- `docs/order-payment-flow.md` - Checkout and payment workflow
- `docs/openapi.yaml` - OpenAPI specification
- `postman/MarketSphere.postman_collection.json` - Postman API collection

## 14. Payment Disclaimer

The current payment workflow uses sandbox payment processing.

It is not connected to a real payment gateway and must not be used to collect actual payments.

## 15. Security Considerations

- Keep secrets in environment variables.
- Never commit `.env` files.
- Use HTTPS in production.
- Restrict production CORS origins.
- Protect webhook endpoints with signature verification.
- Use secure token storage in production.
- Configure database backups.
- Review dependency vulnerabilities before deployment.

## 16. Current Implementation Limitations

- Payment processing is sandbox-only.
- Production deployment configuration is still required.
- Access and refresh token authentication is implemented; browser token storage and production session security require further hardening.
- The recommendation service currently operates independently; production data integration remains future work.

## 17. License

This project is currently maintained as a development and assessment project.
