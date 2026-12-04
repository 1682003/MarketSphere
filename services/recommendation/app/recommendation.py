from collections import defaultdict

def rank_products(products, category=None, viewed_skus=None, limit=10):
    viewed = set(viewed_skus or [])
    ranked = []

    for product in products:
        sku = str(product.get("sku", ""))
        stock = int(product.get("quantity", 0))

        if stock <= 0 or sku in viewed:
            continue

        product_category = product.get("category")

        score = float(product.get("popularity", 0))

        if category and product_category == category:
            score += 100

        if product.get("featured"):
            score += 10

        ranked.append({
            **product,
            "recommendation_score": score
        })

    ranked.sort(
        key=lambda item: (
            -item["recommendation_score"],
            str(item.get("sku", ""))
        )
    )

    return ranked[:max(1, min(limit, 50))]