from decimal import Decimal
from fastapi.testclient import TestClient

from app.main import app
from app.pricing import PricingRequest, calculate_price
from app.feed import normalize_product_feed
from app.recommendation import rank_products

client = TestClient(app)

def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"

def test_pricing_calculation():
    result = calculate_price(PricingRequest(
        base_price=Decimal("1000"),
        discount_percent=Decimal("10"),
        tax_percent=Decimal("18"),
        shipping_fee=Decimal("50")
    ))

    assert result["discounted_price"] == Decimal("900.00")
    assert result["tax"] == Decimal("162.00")
    assert result["final_price"] == Decimal("1112.00")

def test_pricing_api():
    response = client.post("/pricing/calculate", json={
        "base_price": 1000,
        "discount_percent": 10,
        "tax_percent": 18,
        "shipping_fee": 50
    })

    assert response.status_code == 200
    assert response.json()["final_price"] == 1112.0

def test_negative_price_rejected():
    response = client.post("/pricing/calculate", json={
        "base_price": -100
    })

    assert response.status_code == 422

def test_product_feed_normalization():
    result = normalize_product_feed([
        {
            "sku": "ms-101",
            "title": "Headphones",
            "price": "1499",
            "quantity": "5"
        }
    ])

    assert result["accepted"] == 1
    assert result["products"][0]["sku"] == "MS-101"

def test_duplicate_feed_sku_rejected():
    result = normalize_product_feed([
        {"sku": "MS-101", "title": "A", "price": "100", "quantity": "2"},
        {"sku": "MS-101", "title": "B", "price": "200", "quantity": "3"}
    ])

    assert result["accepted"] == 1
    assert result["rejected"] == 1

def test_invalid_feed_price_rejected():
    result = normalize_product_feed([
        {"sku": "MS-102", "title": "A", "price": "-100", "quantity": "2"}
    ])

    assert result["rejected"] == 1

def test_recommendations_prioritize_category():
    products = [
        {"sku": "A", "category": "Electronics", "quantity": 5, "popularity": 10},
        {"sku": "B", "category": "Fashion", "quantity": 5, "popularity": 90}
    ]

    result = rank_products(products, category="Electronics")

    assert result[0]["sku"] == "A"

def test_recommendations_exclude_viewed_and_out_of_stock():
    products = [
        {"sku": "A", "quantity": 5, "popularity": 100},
        {"sku": "B", "quantity": 0, "popularity": 90},
        {"sku": "C", "quantity": 3, "popularity": 80}
    ]

    result = rank_products(products, viewed_skus=["A"])

    assert [item["sku"] for item in result] == ["C"]

def test_recommendation_api():
    response = client.post("/recommendations/rank", json={
        "products": [
            {"sku": "A", "quantity": 5, "popularity": 20},
            {"sku": "B", "quantity": 0, "popularity": 100}
        ]
    })

    assert response.status_code == 200
    assert response.json()["count"] == 1

def test_pricing_full_discount():
    result = calculate_price(PricingRequest(
        base_price=Decimal("500"),
        discount_percent=Decimal("100"),
        tax_percent=Decimal("18"),
        shipping_fee=Decimal("20")
    ))

    assert result["discounted_price"] == Decimal("0.00")
    assert result["tax"] == Decimal("0.00")
    assert result["final_price"] == Decimal("20.00")


def test_pricing_rejects_discount_above_100():
    response = client.post("/pricing/calculate", json={
        "base_price": 500,
        "discount_percent": 101
    })

    assert response.status_code == 422


def test_pricing_rejects_zero_price():
    response = client.post("/pricing/calculate", json={
        "base_price": 0
    })

    assert response.status_code == 422


def test_feed_rejects_negative_quantity():
    result = normalize_product_feed([
        {
            "sku": "MS-201",
            "title": "Keyboard",
            "price": "999",
            "quantity": "-2"
        }
    ])

    assert result["accepted"] == 0
    assert result["rejected"] == 1


def test_feed_rejects_invalid_quantity():
    result = normalize_product_feed([
        {
            "sku": "MS-202",
            "title": "Mouse",
            "price": "499",
            "quantity": "invalid"
        }
    ])

    assert result["accepted"] == 0
    assert result["rejected"] == 1


def test_feed_rejects_missing_title():
    result = normalize_product_feed([
        {
            "sku": "MS-203",
            "title": "",
            "price": "499",
            "quantity": "4"
        }
    ])

    assert result["accepted"] == 0
    assert result["rejected"] == 1


def test_recommendations_prioritize_featured_products():
    products = [
        {"sku": "A", "quantity": 5, "popularity": 10},
        {"sku": "B", "quantity": 5, "popularity": 10, "featured": True}
    ]

    result = rank_products(products)

    assert result[0]["sku"] == "B"


def test_recommendations_use_deterministic_sku_tiebreaker():
    products = [
        {"sku": "Z", "quantity": 5, "popularity": 10},
        {"sku": "A", "quantity": 5, "popularity": 10}
    ]

    result = rank_products(products)

    assert result[0]["sku"] == "A"


def test_recommendations_respect_limit():
    products = [
        {"sku": f"SKU-{i}", "quantity": 5, "popularity": i}
        for i in range(20)
    ]

    result = rank_products(products, limit=3)

    assert len(result) == 3


def test_recommendations_exclude_zero_stock():
    products = [
        {"sku": "A", "quantity": 0, "popularity": 100},
        {"sku": "B", "quantity": 2, "popularity": 10}
    ]

    result = rank_products(products)

    assert len(result) == 1
    assert result[0]["sku"] == "B"
