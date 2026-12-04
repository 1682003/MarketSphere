from fastapi import FastAPI
from pydantic import BaseModel, Field

from app.pricing import PricingRequest, calculate_price
from app.feed import normalize_product_feed
from app.recommendation import rank_products

app = FastAPI(
    title="MarketSphere Intelligence Service",
    version="1.0.0",
    description="Pricing, product feed normalization and recommendations"
)

class FeedRequest(BaseModel):
    records: list[dict]

class RecommendationRequest(BaseModel):
    products: list[dict]
    category: str | None = None
    viewed_skus: list[str] = Field(default_factory=list)
    limit: int = Field(default=10, ge=1, le=50)

@app.get("/health")
def health():
    return {"status": "ok", "service": "marketsphere-intelligence"}

@app.post("/pricing/calculate")
def pricing(request: PricingRequest):
    return calculate_price(request)

@app.post("/feeds/normalize")
def normalize_feed(request: FeedRequest):
    return normalize_product_feed(request.records)

@app.post("/recommendations/rank")
def recommendations(request: RecommendationRequest):
    return {
        "count": len(
            rank_products(
                request.products,
                request.category,
                request.viewed_skus,
                request.limit
            )
        ),
        "recommendations": rank_products(
            request.products,
            request.category,
            request.viewed_skus,
            request.limit
        )
    }