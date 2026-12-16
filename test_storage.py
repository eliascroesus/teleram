from storage import Storage


def test_counts_per_link():
    s = Storage(":memory:")
    s.add_link("instagram", "https://t.me/+aaa")
    s.add_link("partner", "https://t.me/+bbb")

    s.record_join(1, "https://t.me/+aaa")
    s.record_join(2, "https://t.me/+aaa")
    s.record_join(3, "https://t.me/+bbb")
    s.record_join(4, None)
    s.record_leave(2)

    stats = {x.name: x for x in s.link_stats()}
    assert (stats["instagram"].joined, stats["instagram"].still_in) == (2, 1)
    assert (stats["partner"].joined, stats["partner"].still_in) == (1, 1)
    assert s.other_joins() == (1, 1)


def test_rejoin_closes_old_record():
    s = Storage(":memory:")
    s.add_link("a", "https://t.me/+a")
    s.record_join(1, "https://t.me/+a")
    s.record_join(1, "https://t.me/+a")  # missed the "left" event
    stats = s.link_stats()[0]
    assert (stats.joined, stats.still_in) == (2, 1)


def test_name_lookup_ignores_case_and_revoke():
    s = Storage(":memory:")
    s.add_link("Instagram", "https://t.me/+x")
    assert s.get_link("instagram") is not None
    s.mark_revoked("instagram")
    assert s.link_stats()[0].revoked
