import re
from decimal import Decimal, InvalidOperation

def normalize_product_feed(records):
    normalized = []
    errors = []

    seen_skus = set()

    for index, record in enumerate(records):
        try:
            sku = str(record.get("sku", "")).strip().upper()
            title = str(record.get("title", "")).strip()
            raw_price = str(record.get("price", "")).strip()
            raw_quantity = str(record.get("quantity", "")).strip()

            if not sku or not re.fullmatch(r"[A-Z0-9_-]{2,64}", sku):
                raise ValueError("Invalid SKU")

            if sku in seen_skus:
                raise ValueError("Duplicate SKU")

            if not title:
                raise ValueError("Product title is required")

            price = Decimal(raw_price)
            quantity = int(raw_quantity)

            if not price.is_finite() or price <= 0:
                raise ValueError("Price must be positive and finite")

            if quantity < 0:
                raise ValueError("Quantity cannot be negative")

            seen_skus.add(sku)

            normalized.append({
                "sku": sku,
                "title": title,
                "price": str(price.quantize(Decimal("0.01"))),
                "quantity": quantity,
                "currency": "INR"
            })

        except (ValueError, InvalidOperation, TypeError) as exc:
            errors.append({
                "row": index + 1,
                "error": str(exc)
            })

    return {
        "processed": len(records),
        "accepted": len(normalized),
        "rejected": len(errors),
        "products": normalized,
        "errors": errors
    }