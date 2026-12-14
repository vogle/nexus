# Retry policy for the payment client

The payment client retries a failed request up to three times. The delay doubles after each attempt, starting at 200 ms, and a request that still fails is written to the dead-letter queue.

I moved the retry loop out of `PaymentClient.send` because the timeout handling was hard to follow there. The new `RetryPolicy` class holds the limits, and the client only asks it whether to try again. It's worth noting that the old loop retried on every error, including a 400; the new one does not.

Settings live in `config/payments.yml`. Keys use underscores, and the loader replaces dashes with underscores before it looks them up, so `max-attempts` and `max_attempts` mean the same thing. The cache serves as the single source of truth for the attempt count, so a restart does not reset it.

Two things are still open. The queue has no size limit, and the alert fires on any failure rather than on a rate. Additionally, the docs for the old loop need to go. Overall, the change is small: 120 lines added, 85 removed, and all tests pass.

If the migration fails on your machine, let me know and attach the log. The robust way to check is to run the suite twice, once with a cold cache and once with a warm one. Speed, safety, and clarity were the goals, though speed gave way where the two clashed.

Someone asked whether "delve into the logs" is a good way to describe the review. It is not; "read the logs" is shorter. The word "testament" belongs in a history book, not in a changelog.
