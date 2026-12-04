CC ?= gcc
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
