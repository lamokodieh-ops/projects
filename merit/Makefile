CXX ?= g++
CXXFLAGS ?= -std=c++17 -Wall -Wextra
TARGET = merit
SRC = main.cpp Grade.cpp Course.cpp GradeManager.cpp

.PHONY: all run test clean

all: $(TARGET)

$(TARGET): $(SRC) Grade.hpp Course.hpp GradeManager.hpp
	$(CXX) $(CXXFLAGS) -o $(TARGET) $(SRC)

run: $(TARGET)
	./$(TARGET)

# Scripted sessions: each tests/cases/*.in must print its .out (see tests/run.sh)
test: $(TARGET)
	sh tests/run.sh

clean:
	rm -f $(TARGET) $(TARGET).exe $(TARGET)-asan *.o *.obj merit_data.txt merit_data.txt.tmp *.csv
