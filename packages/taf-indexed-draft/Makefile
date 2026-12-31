CC ?= cc
CFLAGS ?= -std=c99 -O2 -Wall -Wextra
all: bench
bench: src/idx.c src/idx2enc.c tools/bench.c
	$(CC) $(CFLAGS) -D_POSIX_C_SOURCE=199309L $^ -lz -o $@
test: src/idx.c src/idx2enc.c test/test.c
	$(CC) $(CFLAGS) -g -fsanitize=address,undefined -fno-sanitize-recover=all $^ -lz -o run-tests
	node test/vectors.mjs ../taf-indexed/index.mjs synthetic test/idx1.vec
	node test/vectors.mjs ../taf-indexed/index.mjs synthetic test/idx1-motion.vec motion
	./run-tests test/idx1.vec test/idx1-motion.vec
clean:
	rm -f bench run-tests test/*.vec
.PHONY: all test clean
