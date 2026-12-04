# make already sets CC to cc, so "CC ?= gcc" alone never applied. Use gcc unless another
# compiler is named (make CC=clang). MinGW on Windows may not have a cc command.
ifeq ($(origin CC),default)
CC = gcc
endif
CFLAGS ?= -Wall -Wextra -std=c11
TARGET = event_manager
SRC = event_manager.c

.PHONY: all run test clean

all: $(TARGET)

$(TARGET): $(SRC)
	$(CC) $(CFLAGS) -o $(TARGET) $(SRC)

run: $(TARGET)
	./$(TARGET)

# Scripted checks: types answers into the program, then checks what it printed and saved
test: $(TARGET)
	sh ./test.sh

clean:
	rm -f $(TARGET) $(TARGET).exe credentials.bin events.bin credentials.bin.tmp events.bin.tmp
