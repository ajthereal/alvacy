# Local check of the book-first migration

A stand-in for the live database (structure and policies as on 1 Jan 2027, no real data), to prove the
migration before go-live. Needs a local Postgres 16 on port 5499.

    P="psql -h /tmp/pg -p 5499 -U postgres"
    $P -c "create database t"; $P -d t -f base.sql -f seed.sql
    $P -d t -At -f counts.sql > before.txt
    $P -d t -f ../2027-01-01-book-first-and-leaders.sql
    $P -d t -At -f counts.sql > after.txt && diff before.txt after.txt   # no output: nobody sees more or less
    $P -d t -f w1.sql -f w2.sql                                           # leader rules: see the echo lines

Result on 1 Jan 2027: no difference before and after; with Lala under Lucky, Lucky sees Lala's clients
(not Lala's own record, not another coach's or team's clients), meal and book photos only until the coach
records the client's consent, and can log reviews and book photos for them but not "self" readings.
