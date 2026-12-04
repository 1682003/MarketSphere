# MarketSphere - Order and Payment Flow

## Checkout Sequence

~~~mermaid
sequenceDiagram
    actor Customer
    participant Web as Next.js Frontend
    participant API as Express API
    participant DB as PostgreSQL
    participant Payment as Sandbox Payment

    Customer->>Web: Submit checkout
    Web->>API: POST /api/orders/checkout
    API->>API: Authenticate customer
    API->>DB: Validate stock and reserve inventory
    API->>DB: Create pending payment order
    DB-->>API: Order created
    API-->>Web: Order details

    Web->>API: POST /api/payments/orders/:id/intent
    API->>DB: Validate order and reservation
    API->>DB: Create payment intent
    API-->>Web: Sandbox payment details

    Payment->>API: POST /api/payments/webhooks/sandbox
    API->>DB: Record payment event
    API->>DB: Update payment and order status
    API->>DB: Confirm or release inventory
    API-->>Payment: Webhook result
~~~

## Order Lifecycle

1. Customer submits a checkout request.
2. Backend validates the request.
3. Inventory is reserved.
4. An order is created with pending payment status.
5. A sandbox payment intent is created.
6. The payment webhook reports success or failure.
7. Successful payment confirms the order and reservation.
8. Failed payment releases reserved inventory.

## Idempotency

Checkout uses an idempotency key to prevent duplicate order creation.

Payment webhook events are recorded to prevent duplicate event processing.

## Reservation Expiry

Inventory reservations have an expiry time. The backend reservation worker periodically checks expired reservations and releases eligible stock.

## Current Limitation

This implementation uses sandbox payment processing. It is not connected to a real payment gateway.
