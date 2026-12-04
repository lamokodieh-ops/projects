/**
 * @file main.cpp
 * @brief Merit — Course & GPA Tracker (CLI)
 */

#include <iostream>
#include <sstream>
#include <string>
#include <optional>
#include <stdexcept>
#include <iomanip>
#include <cctype>
#include <cmath>
#include <algorithm>
#include <cstdio>
#include <cstdlib>

#ifdef _WIN32
    #include <io.h>       // _isatty
#else
    #include <unistd.h>   // isatty
#endif

#include "GradeManager.hpp"
#include "Course.hpp"
#include "Grade.hpp"

const std::string APP_NAME = "Merit";
const std::string APP_VERSION = "1.0.0";
const std::string DATA_FILE = "merit_data.txt";

// ============================================================================
// UTILITY FUNCTIONS - Input Handling
// ============================================================================
//
// Every prompt reads one whole line. Text typed at one prompt then never spills
// into the next one, and "4.5" or "2x" is refused instead of being read as a
// number with the rest left behind for the next question.

/**
 * @brief Thrown when there is no more input to read
 *
 * That happens after Ctrl+D (Ctrl+Z then Enter on Windows), or at the end of a
 * file piped in. main() catches it and closes Merit, because asking again would
 * print the same prompt forever.
 */
struct InputEnded : std::runtime_error {
    InputEnded() : std::runtime_error("input ended") {}
};

/**
 * @brief Read one whole line typed by the user
 * @return The line, without its line ending
 * @throws InputEnded if there is no more input
 */
std::string readLine() {
    std::string line;
    if (!std::getline(std::cin, line)) {
        throw InputEnded();
    }
    return line;
}

/**
 * @brief Remove spaces, tabs and line-ending characters from both ends
 * @param text Text to trim
 * @return Trimmed text, which may be empty
 */
std::string trim(const std::string& text) {
    const size_t start = text.find_first_not_of(" \t\r\n");
    if (start == std::string::npos) {
        return "";
    }
    const size_t end = text.find_last_not_of(" \t\r\n");
    return text.substr(start, end - start + 1);
}

/**
 * @brief Read a line as one whole number
 * Spaces around the number are fine. "4.5", "2x" or a number too big for an
 * int all fail.
 * @param text The line typed by the user
 * @return The number, or no value if the line is not exactly one whole number
 */
std::optional<int> parseInt(const std::string& text) {
    std::istringstream stream(text);
    int value = 0;
    if (!(stream >> value) || !(stream >> std::ws).eof()) {
        return std::nullopt;
    }
    return value;
}

/**
 * @brief Read a line as one number, such as "85" or "92.5"
 * Spaces around the number are fine. Extra text, "nan" and "inf" all fail.
 * @param text The line typed by the user
 * @return The number, or no value if the line is not exactly one number
 */
std::optional<double> parseDouble(const std::string& text) {
    std::istringstream stream(text);
    double value = 0.0;
    if (!(stream >> value) || !(stream >> std::ws).eof() || !std::isfinite(value)) {
        return std::nullopt;
    }
    if (value == 0.0) {
        value = 0.0;  // "-0" becomes plain 0, so it never prints as "-0.00"
    }
    return value;
}

/**
 * @brief Get a valid integer input from the user
 * @param prompt Message to display to the user
 * @param minVal Minimum acceptable value
 * @param maxVal Maximum acceptable value
 * @return Valid integer within the specified range
 */
int getIntInput(const std::string& prompt, int minVal, int maxVal) {
    while (true) {
        std::cout << prompt;
        const std::optional<int> value = parseInt(readLine());
        if (value && *value >= minVal && *value <= maxVal) {
            return *value;
        }
        std::cout << "  Invalid input. Please enter a number between "
                  << minVal << " and " << maxVal << ".\n";
    }
}

/**
 * @brief Which numbers a prompt accepts
 * Scores earned may be 0. Scores possible must be above 0, since they divide.
 * Negative numbers are never valid.
 */
enum class NumberRule {
    zeroOrMore,  ///< 0, 0.5, 85 ...
    aboveZero    ///< 0.5, 85 ... but not 0
};

/**
 * @brief Get a valid double input from the user
 * @param prompt Message to display
 * @param rule Whether 0 is allowed (negative numbers never are)
 * @param current When given, a blank line keeps this value (used by Edit Grade)
 * @return Valid double value
 */
double getDoubleInput(const std::string& prompt, NumberRule rule,
                      std::optional<double> current = std::nullopt) {
    while (true) {
        std::cout << prompt;
        const std::string line = trim(readLine());
        if (line.empty() && current) {
            return *current;
        }
        const std::optional<double> value = parseDouble(line);
        if (value && (*value > 0 || (rule == NumberRule::zeroOrMore && *value == 0))) {
            return *value;
        }
        if (rule == NumberRule::zeroOrMore) {
            std::cout << "  Invalid input. Please enter a number that is 0 or more.\n";
        } else {
            std::cout << "  Invalid input. Please enter a number greater than 0.\n";
        }
    }
}

/**
 * @brief Get a non-empty string input from the user
 * @param prompt Message to display
 * @return Non-empty string, without spaces at either end
 */
std::string getStringInput(const std::string& prompt) {
    while (true) {
        std::cout << prompt;
        const std::string value = trim(readLine());
        if (!value.empty()) {
            return value;
        }
        std::cout << "  Input cannot be empty. Please try again.\n";
    }
}

/**
 * @brief Get a name that can be stored without breaking the '|' save format
 */
std::string getNameInput(const std::string& prompt) {
    while (true) {
        std::string value = getStringInput(prompt);
        if (value.find('|') == std::string::npos) {
            return value;
        }
        std::cout << "  Names cannot contain '|'. Please try again.\n";
    }
}

/**
 * @brief Ask for a new name, where a blank line keeps the current one
 * @param prompt Message to display
 * @param current Name to keep if the user just presses Enter
 * @return The new name without spaces at either end, or the current name
 */
std::string getNameOrKeep(const std::string& prompt, const std::string& current) {
    while (true) {
        std::cout << prompt;
        const std::string value = trim(readLine());
        if (value.empty()) {
            return current;
        }
        if (value.find('|') == std::string::npos) {
            return value;
        }
        std::cout << "  Names cannot contain '|'. Please try again.\n";
    }
}

/**
 * @brief Get a yes/no confirmation from the user
 * @param prompt Message to display
 * @return true for yes, false for no
 */
bool getConfirmation(const std::string& prompt) {
    while (true) {
        std::cout << prompt << " (y/n): ";
        const std::string answer = trim(readLine());

        // Only the first letter counts, so "yes" and "No" work too. The cast to
        // unsigned char keeps std::tolower defined for letters outside ASCII.
        if (!answer.empty()) {
            const int first = std::tolower(static_cast<unsigned char>(answer[0]));
            if (first == 'y') return true;
            if (first == 'n') return false;
        }

        std::cout << "  Please enter 'y' for yes or 'n' for no.\n";
    }
}

/**
 * @brief Pause and wait for user to press Enter
 * Reads the whole line, so anything typed here cannot reach the next prompt.
 */
void pauseForUser() {
    std::cout << "\n  Press Enter to continue...";
    readLine();
}

/**
 * @brief Clear the screen (cross-platform attempt)
 *
 * Skipped when output goes to a file or a pipe instead of a terminal. A scripted
 * run (such as `make test`) then gets plain text, not terminal control codes or
 * "TERM environment variable not set" errors.
 */
void clearScreen() {
    #ifdef _WIN32
        if (!_isatty(_fileno(stdout))) return;
        system("cls");
    #else
        if (!isatty(STDOUT_FILENO)) return;
        system("clear");
    #endif
}

// ============================================================================
// DISPLAY FUNCTIONS
// ============================================================================

/**
 * @brief Display the application header/banner
 */
void displayHeader() {
    std::cout << "\n";
    std::cout << APP_NAME << ": Course & GPA Tracker  v" << APP_VERSION << "\n";
    std::cout << "Track courses, assignments, and credit-weighted GPA.\n";
    std::cout << "----------------------------------------------------\n";
}

/**
 * @brief Display the main menu
 */
void displayMainMenu() {
    std::cout << "\nMain Menu\n";
    std::cout << "---------\n";
    std::cout << "1. View All Courses\n";
    std::cout << "2. Add New Course\n";
    std::cout << "3. Select Course (Manage Grades)\n";
    std::cout << "4. Delete Course\n";
    std::cout << "5. View GPA Summary\n";
    std::cout << "6. View Detailed Report\n";
    std::cout << "7. Save Data\n";
    std::cout << "8. Export to CSV\n";
    std::cout << "0. Exit\n";
}

/**
 * @brief Display the course menu
 * @param courseName Name of the currently selected course
 */
void displayCourseMenu(const std::string& courseName) {
    std::cout << "\nCourse: " << courseName << "\n";
    std::cout << "-------\n";
    std::cout << "1. View All Grades\n";
    std::cout << "2. Add New Grade\n";
    std::cout << "3. Edit Grade\n";
    std::cout << "4. Delete Grade\n";
    std::cout << "5. View Course Summary\n";
    std::cout << "6. Edit Course Details\n";
    std::cout << "0. Back to Main Menu\n";
}

// ============================================================================
// COURSE MANAGEMENT FUNCTIONS
// ============================================================================

/**
 * @brief Add a new course to the grade manager
 * @param manager Reference to the GradeManager
 */
void addCourse(GradeManager& manager) {
    std::cout << "\n  === ADD NEW COURSE ===\n\n";
    
    // Get course name
    std::string courseName = getNameInput("  Enter course name: ");
    
    // Check for duplicate
    if (manager.courseExists(courseName)) {
        std::cout << "\n  Error: A course with this name already exists.\n";
        pauseForUser();
        return;
    }
    
    // Get credit hours
    int credits = getIntInput("  Enter credit hours (1-6): ", 1, 6);
    
    // Add the course
    if (manager.addCourse(courseName, credits)) {
        std::cout << "\n  ✓ Course '" << courseName << "' added successfully.\n";
    } else {
        std::cout << "\n  Error: Failed to add course.\n";
    }
    
    pauseForUser();
}

/**
 * @brief Delete a course from the grade manager
 * @param manager Reference to the GradeManager
 */
void deleteCourse(GradeManager& manager) {
    std::cout << "\nDelete Course\n";
    std::cout << "-------------\n";
    
    if (manager.getCourseCount() == 0) {
        std::cout << "\n  No courses to delete.\n";
        pauseForUser();
        return;
    }
    
    // Display courses
    manager.displayAllCourses();
    
    // Get course selection
    int selection = getIntInput("\n  Enter course number to delete (0 to cancel): ", 
                                0, static_cast<int>(manager.getCourseCount()));
    
    if (selection == 0) {
        std::cout << "  Operation cancelled.\n";
        pauseForUser();
        return;
    }
    
    // Get confirmation
    const Course* course = manager.selectCourse(selection - 1);
    if (course) {
        std::cout << "\n  You are about to delete: " << course->getCourseName() << "\n";
        std::cout << "  This will delete all " << course->getGradeCount() << " grades in this course.\n";
        
        if (getConfirmation("  Are you sure?")) {
            if (manager.deleteCourse(selection - 1)) {
                std::cout << "\n  ✓ Course deleted successfully.\n";
            } else {
                std::cout << "\n  Error: Failed to delete course.\n";
            }
        } else {
            std::cout << "  Operation cancelled.\n";
        }
    }
    
    pauseForUser();
}

/**
 * @brief Select a course for grade management
 * @param manager Reference to the GradeManager
 * @return Pointer to selected course, or nullptr if cancelled
 */
Course* selectCourse(GradeManager& manager) {
    if (manager.getCourseCount() == 0) {
        std::cout << "\n  No courses available. Please add a course first.\n";
        pauseForUser();
        return nullptr;
    }
    
    manager.displayAllCourses();
    
    int selection = getIntInput("\n  Enter course number (0 to cancel): ", 
                                0, static_cast<int>(manager.getCourseCount()));
    
    if (selection == 0) {
        return nullptr;
    }
    
    return manager.selectCourse(selection - 1);
}

// ============================================================================
// GRADE MANAGEMENT FUNCTIONS
// ============================================================================

/**
 * @brief Add a new grade to a course
 * @param course Reference to the Course
 */
void addGrade(Course& course) {
    std::cout << "\nAdd New Grade\n";
    std::cout << "-------------\n\n";
    
    // Get assignment name
    std::string assignmentName = getNameInput("  Enter assignment name: ");
    
    // Get score earned
    double scoreEarned = getDoubleInput("  Enter score earned: ", NumberRule::zeroOrMore);
    
    // Get score possible
    double scorePossible = getDoubleInput("  Enter score possible: ", NumberRule::aboveZero);
    
    // Ask about weight
    double weight = 1.0;
    if (getConfirmation("  Do you want to set a custom weight?")) {
        weight = getDoubleInput("  Enter weight (e.g., 0.1 for 10%): ", NumberRule::aboveZero);
    }
    
    // Add the grade
    course.addGrade(assignmentName, scoreEarned, scorePossible, weight);
    
    double percentage = (scoreEarned / scorePossible) * 100.0;
    std::cout << std::fixed << std::setprecision(2);
    std::cout << "\n  ✓ Grade added successfully.\n";
    std::cout << "    " << assignmentName << ": " << scoreEarned << "/" << scorePossible 
              << " (" << percentage << "%)\n";
    
    pauseForUser();
}

/**
 * @brief Edit an existing grade in a course
 * @param course Reference to the Course
 * @return true if the grade was changed (so there is something to save)
 */
bool editGrade(Course& course) {
    std::cout << "\nEdit Grade\n";
    std::cout << "----------\n";
    
    if (course.getGradeCount() == 0) {
        std::cout << "\n  No grades to edit.\n";
        pauseForUser();
        return false;
    }
    
    // Display current grades
    course.displayGrades();
    
    // Select grade to edit
    int selection = getIntInput("\n  Enter grade number to edit (0 to cancel): ",
                                0, static_cast<int>(course.getGradeCount()));
    
    if (selection == 0) {
        std::cout << "  Operation cancelled.\n";
        pauseForUser();
        return false;
    }
    
    size_t index = selection - 1;
    const Grade& oldGrade = course.getGrade(index);
    
    std::cout << "\n  Current grade: " << oldGrade.getAssignmentName() 
              << " - " << oldGrade.getScoreEarned() << "/" << oldGrade.getScorePossible()
              << " (Weight: " << oldGrade.getWeight() << ")\n\n";
    
    // Edit fields
    std::cout << "  Leave blank and press Enter to keep current value.\n\n";
    
    // Assignment name
    std::cout << "  Current name: " << oldGrade.getAssignmentName() << "\n";
    const std::string newName = getNameOrKeep("  New name (or Enter to keep): ",
                                              oldGrade.getAssignmentName());
    
    // Score earned
    std::cout << "  Current score earned: " << oldGrade.getScoreEarned() << "\n";
    double newEarned = getDoubleInput("  New score earned: ", NumberRule::zeroOrMore,
                                      oldGrade.getScoreEarned());
    
    // Score possible
    std::cout << "  Current score possible: " << oldGrade.getScorePossible() << "\n";
    double newPossible = getDoubleInput("  New score possible: ", NumberRule::aboveZero,
                                        oldGrade.getScorePossible());
    
    // Weight
    std::cout << "  Current weight: " << oldGrade.getWeight() << "\n";
    double newWeight = getDoubleInput("  New weight: ", NumberRule::zeroOrMore,
                                      oldGrade.getWeight());
    
    // Create and apply new grade
    Grade newGrade(newName, newEarned, newPossible, newWeight);
    
    const bool updated = course.editGrade(index, newGrade);
    if (updated) {
        std::cout << "\n  ✓ Grade updated successfully.\n";
    } else {
        std::cout << "\n  Error: Failed to update grade.\n";
    }
    
    pauseForUser();
    return updated;
}

/**
 * @brief Delete a grade from a course
 * @param course Reference to the Course
 * @return true if a grade was deleted (so there is something to save)
 */
bool deleteGrade(Course& course) {
    std::cout << "\nDelete Grade\n";
    std::cout << "------------\n";
    
    if (course.getGradeCount() == 0) {
        std::cout << "\n  No grades to delete.\n";
        pauseForUser();
        return false;
    }
    
    // Display current grades
    course.displayGrades();
    
    // Select grade to delete
    int selection = getIntInput("\n  Enter grade number to delete (0 to cancel): ",
                                0, static_cast<int>(course.getGradeCount()));
    
    if (selection == 0) {
        std::cout << "  Operation cancelled.\n";
        pauseForUser();
        return false;
    }
    
    size_t index = selection - 1;
    const Grade& grade = course.getGrade(index);
    
    std::cout << "\n  You are about to delete: " << grade.getAssignmentName() << "\n";
    
    bool deleted = false;
    if (getConfirmation("  Are you sure?")) {
        deleted = course.removeGrade(index);
        if (deleted) {
            std::cout << "\n  ✓ Grade deleted successfully.\n";
        } else {
            std::cout << "\n  Error: Failed to delete grade.\n";
        }
    } else {
        std::cout << "  Operation cancelled.\n";
    }
    
    pauseForUser();
    return deleted;
}

/**
 * @brief Edit course details (name, credits)
 * @param course Reference to the Course
 * @param manager Reference to the GradeManager (for duplicate checking)
 * @return true if the name or credits changed (so there is something to save)
 */
bool editCourseDetails(Course& course, GradeManager& manager) {
    bool changed = false;

    std::cout << "\nEdit Course Details\n";
    std::cout << "-------------------\n\n";
    
    std::cout << "  Current name: " << course.getCourseName() << "\n";
    std::cout << "  Current credits: " << course.getCreditHours() << "\n\n";
    
    // Edit name (a blank line keeps it, and '|' asks again)
    const std::string newName = getNameOrKeep("  Enter new name (or Enter to keep current): ",
                                              course.getCourseName());

    if (newName != course.getCourseName()) {
        // Names match without regard to capitals, so a change of capitals only
        // ("intro to stats" to "Intro to Stats") finds this same course. That is
        // fine. Only another course with the name blocks the change.
        const int existing = manager.findCourseIndex(newName);
        if (existing >= 0 && manager.selectCourse(static_cast<size_t>(existing)) != &course) {
            std::cout << "  Error: A course with this name already exists.\n";
        } else if (!course.setCourseName(newName)) {
            std::cout << "  Error: Invalid course name.\n";
        } else {
            std::cout << "  ✓ Course name updated.\n";
            changed = true;
        }
    }
    
    // Edit credits
    if (getConfirmation("  Do you want to change credit hours?")) {
        int newCredits = getIntInput("  Enter new credit hours (1-6): ", 1, 6);
        course.setCreditHours(newCredits);
        std::cout << "  ✓ Credit hours updated.\n";
        changed = true;
    }
    
    pauseForUser();
    return changed;
}

// ============================================================================
// COURSE MENU HANDLER
// ============================================================================

/**
 * @brief Handle the course-specific menu loop
 * @param course Pointer to the selected course
 * @param manager Reference to the GradeManager
 */
void handleCourseMenu(Course* course, GradeManager& manager) {
    if (!course) return;
    
    bool courseMenuRunning = true;
    
    while (courseMenuRunning) {
        clearScreen();
        displayCourseMenu(course->getCourseName());
        
        int choice = getIntInput("  Enter your choice: ", 0, 6);
        
        switch (choice) {
            case 1:  // View All Grades
                course->displayCourse();
                pauseForUser();
                break;
                
            case 2:  // Add New Grade
                addGrade(*course);
                manager.markModified();
                break;
                
            case 3:  // Edit Grade
                // Only flag unsaved changes when something changed, not after a cancel
                if (editGrade(*course)) {
                    manager.markModified();
                }
                break;
                
            case 4:  // Delete Grade
                if (deleteGrade(*course)) {
                    manager.markModified();
                }
                break;
                
            case 5:  // View Course Summary
                course->displaySummary();
                pauseForUser();
                break;
                
            case 6:  // Edit Course Details
                if (editCourseDetails(*course, manager)) {
                    manager.markModified();
                }
                break;
                
            case 0:  // Back to Main Menu
                courseMenuRunning = false;
                break;
                
            default:
                std::cout << "  Invalid option. Please try again.\n";
                pauseForUser();
        }
    }
}

// ============================================================================
// MAIN MENU HANDLER
// ============================================================================

/**
 * @brief Handle the main menu loop
 * @param manager Reference to the GradeManager
 */
void handleMainMenu(GradeManager& manager) {
    bool running = true;
    
    while (running) {
        clearScreen();
        displayHeader();
        
        // Show unsaved changes indicator
        if (manager.hasUnsavedChanges()) {
            std::cout << "  You have unsaved changes.\n";
        }
        
        displayMainMenu();
        
        int choice = getIntInput("  Enter your choice: ", 0, 8);
        
        switch (choice) {
            case 1:  // View All Courses
                manager.displayAllCourses();
                pauseForUser();
                break;
                
            case 2:  // Add New Course
                addCourse(manager);
                break;
                
            case 3: {  // Select Course
                Course* selectedCourse = selectCourse(manager);
                if (selectedCourse) {
                    handleCourseMenu(selectedCourse, manager);
                }
                break;
            }
                
            case 4:  // Delete Course
                deleteCourse(manager);
                break;
                
            case 5:  // View GPA Summary
                manager.displayGPABreakdown();
                pauseForUser();
                break;
                
            case 6:  // View Detailed Report
                manager.displayDetailedReport();
                pauseForUser();
                break;
                
            case 7:  // Save Data
                if (manager.saveData()) {
                    manager.markSaved();
                    std::cout << "\n  ✓ Data saved successfully.\n";
                } else {
                    std::cout << "\n  Error: Failed to save data.\n";
                }
                pauseForUser();
                break;
                
            case 8: {  // Export to CSV
                std::string filename = getStringInput("  Enter CSV filename: ");
                // Check if filename ends with .csv (C++17 compatible)
                if (filename.length() < 4 || filename.substr(filename.length() - 4) != ".csv") {
                    filename += ".csv";
                }
                if (manager.exportToCSV(filename)) {
                    std::cout << "\n  ✓ Data exported to " << filename << " successfully.\n";
                } else {
                    std::cout << "\n  Error: Failed to export data.\n";
                }
                pauseForUser();
                break;
            }
                
            case 0:  // Exit
                if (manager.hasUnsavedChanges()) {
                    std::cout << "\n  You have unsaved changes.\n";
                    if (getConfirmation("  Do you want to save before exiting?")) {
                        if (manager.saveData()) {
                            manager.markSaved();
                            std::cout << "  ✓ Data saved successfully.\n";
                        } else {
                            // Say so, so "n" at the next question keeps Merit open
                            std::cout << "  Error: Failed to save data. Your changes are not saved yet.\n";
                        }
                    }
                }
                
                if (getConfirmation("  Are you sure you want to exit?")) {
                    running = false;
                    std::cout << "\n  Thanks for using Merit. Goodbye.\n\n";
                }
                break;
                
            default:
                std::cout << "  Invalid option. Please try again.\n";
                pauseForUser();
        }
    }
}

// ============================================================================
// MAIN FUNCTION
// ============================================================================

int main() {
    GradeManager manager(DATA_FILE);

    clearScreen();
    displayHeader();

    if (!manager.getLoadWarning().empty()) {
        // The save file could not be read. Say so here, after the screen is
        // cleared, instead of greeting the user as if there were no data.
        std::cout << "\n  " << manager.getLoadWarning();
    } else if (manager.getCourseCount() > 0) {
        std::cout << "\n  Loaded " << manager.getCourseCount() << " course(s) from save file.\n";
    } else {
        std::cout << "\n  Welcome. No saved data yet. Add a course to begin.\n";
    }

    try {
        pauseForUser();
        handleMainMenu(manager);
    } catch (const InputEnded&) {
        // Nothing more can be typed (Ctrl+D, or the end of a piped file), so close
        // instead of asking again forever. Merit only saves when the user says so,
        // so mention any changes that were not saved.
        std::cout << "\n\n  Input ended, so Merit is closing.\n";
        if (manager.hasUnsavedChanges()) {
            std::cout << "  Changes since the last save were not saved.\n";
        }
        std::cout << "\n";
    }
    return 0;
}

