from decimal import Decimal, ROUND_HALF_UP
from pydantic import BaseModel, Field, field_validator

class PricingRequest(BaseModel):
    base_price: Decimal = Field(gt=0)
    discount_percent: Decimal = Field(default=0, ge=0, le=100)
    tax_percent: Decimal = Field(default=18, ge=0, le=100)
    shipping_fee: Decimal = Field(default=0, ge=0)

    @field_validator("base_price", "discount_percent", "tax_percent", "shipping_fee")
    @classmethod
    def validate_finite(cls, value):
        if not value.is_finite():
            raise ValueError("Pricing values must be finite")
        return value

def calculate_price(data: PricingRequest):
    discount = data.base_price * data.discount_percent / Decimal("100")
    discounted_price = data.base_price - discount
    tax = discounted_price * data.tax_percent / Decimal("100")
    total = discounted_price + tax + data.shipping_fee

    money = lambda value: value.quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )

    return {
        "base_price": money(data.base_price),
        "discount": money(discount),
        "discounted_price": money(discounted_price),
        "tax": money(tax),
        "shipping_fee": money(data.shipping_fee),
        "final_price": money(total),
        "currency": "INR"
    }