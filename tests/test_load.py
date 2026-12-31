import httpx
import pytest

from load_test import read, run, summarize


def test_statistics():
    samples = [(i, None) for i in range(1, 20)] + [(20, "HTTP 429")]
    result = summarize(samples, 2)
    assert result["p50_ms"] == 10 and result["p95_ms"] == 19
    assert result["requests_per_second"] == 10
    assert result["successful_per_second"] == 9.5
    assert result["errors"] == 1


@pytest.mark.parametrize("count,workers", [(0, 1), (1001, 1), (10, 17), (10, 0)])
def test_bounds(count, workers):
    with pytest.raises(ValueError):
        run(count, workers)


def test_throttled_response_counts_as_error():
    with httpx.Client(
        base_url="http://testserver",
        transport=httpx.MockTransport(lambda _: httpx.Response(429)),
    ) as client:
        assert read(client, "fixture")[1] == "HTTP 429"
