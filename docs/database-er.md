# MarketSphere - Database ER Diagram

The database uses PostgreSQL and Prisma ORM.

~~~mermaid
erDiagram
    User ||--o| SellerProfile : has
    User ||--o{ Product : owns
    Category ||--o{ Product : classifies
    Product ||--o{ ProductVariant : contains
    ProductVariant ||--o| Inventory : tracks
    User ||--o| Cart : owns
    Cart ||--o{ CartItem : contains
    ProductVariant ||--o{ CartItem : selected_as
    User ||--o{ Order : places
    Order ||--o{ OrderItem : contains
    ProductVariant ||--o{ OrderItem : ordered_as
    Order ||--o{ InventoryReservation : reserves
    ProductVariant ||--o{ InventoryReservation : reserved_for
    Order ||--o| Payment : paid_by
    Payment ||--o{ PaymentEvent : records
    User ||--o{ RefreshToken : owns
~~~

## Main Entities

- User: customer, seller and administrative accounts.
- SellerProfile: seller-specific profile information.
- Category: product classification.
- Product: marketplace product.
- ProductVariant: SKU, variant name and price.
- Inventory: available and reserved stock.
- Cart: customer's shopping cart.
- CartItem: products selected in a cart.
- Order: checkout transaction.
- OrderItem: products and quantities in an order.
- InventoryReservation: temporary stock reservation.
- Payment: payment transaction information.
- PaymentEvent: payment webhook event history.
- RefreshToken: authentication refresh token records.

## Important Relationships

- A seller can own multiple products.
- A product can contain multiple variants.
- Each variant has an inventory record.
- An order contains multiple order items.
- Inventory reservations are associated with orders and variants.
- Payment events record payment-related events.

Note: The diagram is a conceptual representation of the Prisma data model.
