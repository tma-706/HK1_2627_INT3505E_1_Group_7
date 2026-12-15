"""Public Found discovery and the two-page owner workload."""

from datetime import date, datetime, timedelta
from urllib.parse import quote

from common import pace, require


PAGE_SIZE = 20
PRIVATE_FIELDS = {"privateNote", "verificationQuestions", "location", "originalText"}


def check_page(payload, headers, count, has_next):
    require(headers.get("Cache-Control") == "no-store", "post_page_cache_policy")
    require(isinstance(payload, dict) and isinstance(payload.get("items"), list),
            "invalid_post_page")
    require(len(payload["items"]) == count, "unexpected_post_page_size")
    cursor = payload.get("nextCursor")
    valid_cursor = isinstance(cursor, str) and bool(cursor) if has_next else cursor is None
    require("nextCursor" in payload and valid_cursor, "unexpected_post_page_cursor")


def check_public(post, excluded_ids):
    require(isinstance(post, dict) and isinstance(post.get("postId"), str)
            and post["postId"] not in excluded_ids and post.get("type") == "found"
            and post.get("status") == "open" and post.get("visibility") == "visible",
            "ineligible_public_post")
    require(not PRIVATE_FIELDS.intersection(post), "private_post_fields_in_public_projection")


def check_order(items, seen):
    ids = [item["postId"] for item in items]
    require(len(ids) == len(set(ids)) and not seen.intersection(ids), "duplicate_post_across_pages")
    keys = [(datetime.fromisoformat(item["publishedAt"]), item["postId"]) for item in items]
    require(keys == sorted(keys, reverse=True), "post_order_mismatch")
    seen.update(ids)
    return keys


def check_problem(status):
    def validate(payload, _headers):
        require(isinstance(payload, dict) and payload.get("status") == status
                and bool(payload.get("code")), "invalid_post_problem")
    return validate


def discovery(actor, fixture, smoke=False):
    excluded_ids = set(fixture["excludedIds"])
    eligible_ids = set(fixture["eligibleIds"])
    keyword = fixture["keyword"]
    start_date = date.fromisoformat(fixture["date"])
    from_value = f"{start_date}T00:00:00+07:00"
    to_value = f"{start_date + timedelta(days=1)}T00:00:00+07:00"
    start, end = datetime.fromisoformat(from_value), datetime.fromisoformat(to_value)
    base = {"type": "found", "limit": PAGE_SIZE}
    query = {**base, "q": keyword, "from": from_value, "to": to_value,
             "areaId": fixture["areaId"]}
    if smoke or actor.token:
        query.update(searchLat=21.0383464, searchLng=105.7833447, searchRadiusM=30)
    member_token = fixture["memberTokens"][0]

    def feed_page(payload, headers):
        check_page(payload, headers, PAGE_SIZE, has_next=True)
        for post in payload["items"]:
            check_public(post, excluded_ids)
        check_order(payload["items"], set())

    feed = actor.request("listPublicPosts.feed", "posts", params=base,
                         validate=feed_page)
    pace()

    seen = set()
    previous_keys = []

    def search_page(count, has_next, cursor=None):
        def validate(payload, headers):
            check_page(payload, headers, count, has_next)
            require(not has_next or payload["nextCursor"] != cursor, "public_cursor_did_not_advance")
            for post in payload["items"]:
                check_public(post, excluded_ids)
                searchable = f"{post.get('title', '')} {post.get('description', '')}".lower()
                occurred = datetime.fromisoformat(post["occurredAt"])
                require(post["postId"] in eligible_ids and keyword.lower() in searchable
                        and start <= occurred < end and post.get("areaId") == fixture["areaId"],
                        "public_search_filter_mismatch")
            keys = check_order(payload["items"], seen)
            require(not keys or not previous_keys or previous_keys[-1] > keys[0],
                    "public_cursor_order_mismatch")
            previous_keys[:] = keys
        return validate

    first = actor.request("listPublicPosts.searchFirstPage", "posts", params=query,
                          validate=search_page(PAGE_SIZE, True))
    pace()
    second = actor.request("listPublicPosts.searchNextPage", "posts",
                           params={**query, "cursor": first["nextCursor"]},
                           validate=search_page(PAGE_SIZE, True, first["nextCursor"]))
    pace()

    post_id = second["items"][0]["postId"]

    def detail(payload, headers):
        check_public(payload, excluded_ids)
        require(payload["postId"] == post_id and isinstance(payload.get("photos"), list)
                and isinstance(payload.get("author"), dict) and payload["author"].get("displayName")
                and payload.get("description") and payload.get("shareUrl")
                and headers.get("Cache-Control") == "no-store", "invalid_public_detail")

    path = f"posts/{quote(post_id, safe='')}"
    public_detail = actor.request("getPublicPost", path, validate=detail)
    if actor.token:
        actor.request("getMyPost.claimAccess", f"me/{path}", 404, validate=check_problem(404))
    if smoke:
        actor.request("listPublicPosts.searchLastPage", "posts",
                      params={**query, "cursor": second["nextCursor"]}, anonymous=True,
                      validate=search_page(len(eligible_ids) - 2 * PAGE_SIZE, False))
        require(seen == eligible_ids, "public_search_result_set_mismatch")
        actor.request("listPublicPosts.cursorMismatch", "posts", 400, anonymous=True,
                      params={**query, "q": keyword + "-different", "cursor": first["nextCursor"]},
                      validate=check_problem(400))
        for excluded_id in excluded_ids:
            actor.request("getPublicPost.concealed", f"posts/{quote(excluded_id, safe='')}",
                          404, anonymous=True, validate=check_problem(404))
        if member_token:
            previous_token = actor.token
            actor.token = member_token
            try:
                def member_feed(payload, headers):
                    feed_page(payload, headers)
                    require(payload["items"] == feed["items"], "guest_member_feed_projection_mismatch")

                def member_detail(payload, headers):
                    detail(payload, headers)
                    require(payload == public_detail, "guest_member_detail_projection_mismatch")

                actor.request("listPublicPosts.memberFeed", "posts", params=base, validate=member_feed)
                actor.request("getPublicPost.member", path, validate=member_detail)
                actor.request("getMyPost.claimAccess", f"me/{path}", 404, validate=check_problem(404))
            finally:
                actor.token = previous_token


def owner_pages(actor, fixture, smoke=False):
    expected_ids = set(fixture["postIds"])
    require(len(expected_ids) == 2 * PAGE_SIZE, "invalid_owner_fixture_size")
    base = {"type": "lost", "limit": PAGE_SIZE}
    seen = set()
    previous_keys = []

    def validate_page(has_next):
        def validate(payload, headers):
            check_page(payload, headers, PAGE_SIZE, has_next)
            for post in payload["items"]:
                require(post.get("postId") in expected_ids and post.get("type") == "lost",
                        "unexpected_post_in_owner_page")
            keys = check_order(payload["items"], seen)
            require(not previous_keys or previous_keys[-1] > keys[0], "owner_cursor_order_mismatch")
            previous_keys[:] = keys
        return validate

    first = actor.request("listMyPosts.firstPage", "me/posts", params=base, validate=validate_page(True))
    pace(3, 8)
    actor.request("listMyPosts.nextPage", "me/posts",
                  params={**base, "cursor": first["nextCursor"]}, validate=validate_page(False))
    if smoke:
        actor.request("listMyPosts.cursorMismatch", "me/posts", 400,
                      params={**base, "type": "found", "cursor": first["nextCursor"]},
                      validate=check_problem(400))
        foreign_cursor = fixture.get("foreignCursor")
        if foreign_cursor:
            actor.request("listMyPosts.foreignCursor", "me/posts", 400,
                          params={**base, "cursor": foreign_cursor}, validate=check_problem(400))
        post_id = first["items"][0]["postId"]
        actor.request("getPublicPost.private", f"posts/{quote(post_id, safe='')}",
                      404, anonymous=True, validate=check_problem(404))
