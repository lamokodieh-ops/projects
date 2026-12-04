/**
 * @file GradeManager.cpp
 * @brief Implementation file for the GradeManager class
 * @author Grade Tracker Application
 * @date August 2024
 * 
 * This file contains the implementation of all GradeManager class methods,
 * including course management, GPA calculations, and file I/O operations.
 */

#include "GradeManager.hpp"
#include <fstream>
#include <sstream>
#include <iostream>
#include <iomanip>
#include <algorithm>
#include <cctype>
#include <filesystem>
#include <chrono>
#include <ctime>
#include <cstdio>
#include <stdexcept>

// File format version for compatibility checking
const std::string GradeManager::FILE_VERSION = "MERIT_V1.0";

namespace {
/**
 * Quote a text value for a CSV cell (RFC 4180): wrap it in double quotes and
 * double every quote inside, so commas and quotes in a name stay in one cell.
 * Example: Essay "Draft", v2  ->  "Essay ""Draft"", v2"
 */
std::string csvField(const std::string& text) {
    std::string quoted = "\"";
    for (const char c : text) {
        if (c == '"') {
            quoted += '"';
        }
        quoted += c;
    }
    quoted += '"';
    return quoted;
}
}  // namespace

// ============================================================================
// CONSTRUCTORS & DESTRUCTOR
// ============================================================================

/**
 * Default constructor with default file path
 */
GradeManager::GradeManager() 
    : dataFilePath("merit_data.txt"),
      dataModified(false) {
    loadData();
}

/**
 * Constructor with custom file path
 */
GradeManager::GradeManager(const std::string& filePath) 
    : dataFilePath(filePath),
      dataModified(false) {
    loadData();
}

/**
 * Destructor - optionally auto-save
 * Note: Uncomment auto-save if desired behavior
 */
GradeManager::~GradeManager() {
    // Optional: Auto-save on exit
    // if (dataModified) {
    //     saveData();
    // }
}

// ============================================================================
// COURSE MANAGEMENT
// ============================================================================

bool GradeManager::addCourse(const Course& course) {
    // Check for duplicate course name
    if (courseExists(course.getCourseName())) {
        return false;  // Duplicate name
    }
    
    courses.push_back(course);
    markModified();
    return true;
}

bool GradeManager::addCourse(const std::string& courseName, int creditHours) {
    // Validate input
    if (courseName.empty() || courseName.find('|') != std::string::npos) {
        return false;  // Empty name and '|' break the save format
    }
    
    // Check for duplicate
    if (courseExists(courseName)) {
        return false;
    }
    
    courses.emplace_back(courseName, creditHours);
    markModified();
    return true;
}

bool GradeManager::deleteCourse(size_t index) {
    if (index >= courses.size()) {
        return false;  // Invalid index
    }
    
    courses.erase(courses.begin() + index);
    markModified();
    return true;
}

bool GradeManager::deleteCourseByName(const std::string& courseName) {
    int index = findCourseIndex(courseName);
    if (index < 0) {
        return false;  // Course not found
    }
    
    return deleteCourse(static_cast<size_t>(index));
}

Course* GradeManager::selectCourse(size_t index) {
    if (index >= courses.size()) {
        return nullptr;  // Invalid index
    }
    
    return &courses[index];
}

Course* GradeManager::selectCourseByName(const std::string& courseName) {
    int index = findCourseIndex(courseName);
    if (index < 0) {
        return nullptr;
    }
    
    return &courses[static_cast<size_t>(index)];
}

bool GradeManager::courseExists(const std::string& courseName) const {
    return findCourseIndex(courseName) >= 0;
}

size_t GradeManager::getCourseCount() const {
    return courses.size();
}

const std::vector<Course>& GradeManager::getAllCourses() const {
    return courses;
}

int GradeManager::findCourseIndex(const std::string& courseName) const {
    for (size_t i = 0; i < courses.size(); ++i) {
        // Case-insensitive comparison
        std::string name1 = courses[i].getCourseName();
        std::string name2 = courseName;
        
        // Convert to lowercase for comparison. std::tolower is only defined for
        // values that fit in an unsigned char, and a plain char holding a byte
        // of a name like "Économie" is negative, so each byte is cast first.
        const auto toLower = [](unsigned char c) { return static_cast<char>(std::tolower(c)); };
        std::transform(name1.begin(), name1.end(), name1.begin(), toLower);
        std::transform(name2.begin(), name2.end(), name2.begin(), toLower);
        
        if (name1 == name2) {
            return static_cast<int>(i);
        }
    }
    return -1;  // Not found
}

// ============================================================================
// GPA CALCULATION
// ============================================================================

/**
 * Compute overall GPA using credit-weighted average
 * Formula: Sum(GPA_points * credit_hours) / Sum(credit_hours)
 */
double GradeManager::computeOverallGPA() const {
    if (courses.empty()) {
        return 0.0;
    }
    
    double totalGradePoints = computeTotalGradePoints();
    int totalCredits = computeTotalCredits();
    
    if (totalCredits == 0) {
        return 0.0;
    }
    
    return totalGradePoints / totalCredits;
}

int GradeManager::computeTotalCredits() const {
    int total = 0;
    for (const auto& course : courses) {
        // Only count courses with grades that count (a weight above 0)
        if (course.hasCountedGrades()) {
            total += course.getCreditHours();
        }
    }
    return total;
}

double GradeManager::computeTotalGradePoints() const {
    double total = 0.0;
    for (const auto& course : courses) {
        // Only count courses with grades that count (a weight above 0)
        if (course.hasCountedGrades()) {
            double courseAvg = course.computeCourseAverage();
            double gpaPoints = Course::percentageToGPA(courseAvg);
            total += gpaPoints * course.getCreditHours();
        }
    }
    return total;
}

/**
 * Display detailed GPA breakdown showing contribution of each course
 */
void GradeManager::displayGPABreakdown() const {
    std::cout << std::fixed << std::setprecision(2);
    
    std::cout << "\nGPA Calculation Breakdown\n";
    std::cout << "-------------------------\n\n";
    
    if (courses.empty()) {
        std::cout << "No courses to calculate GPA.\n";
        return;
    }
    
    double totalQualityPoints = 0.0;
    int totalCredits = 0;
    
    for (const auto& course : courses) {
        // Same rule as computeTotalCredits(): no counted grades, no GPA
        if (!course.hasCountedGrades()) {
            std::cout << course.getCourseName() << " (" << course.getCreditHours() << " credits) - "
                      << (course.getGradeCount() == 0 ? "No grades recorded"
                                                      : "Not counted, every grade has weight 0")
                      << "\n";
            continue;
        }
        
        double avg = course.computeCourseAverage();
        std::string letterGrade = Course::percentageToLetterGrade(avg);
        double gpaPoints = Course::percentageToGPA(avg);
        double qualityPoints = gpaPoints * course.getCreditHours();
        
        totalQualityPoints += qualityPoints;
        totalCredits += course.getCreditHours();
        
        std::cout << course.getCourseName() << " (" << course.getCreditHours() << " credits): "
                  << avg << "% (" << letterGrade << ") - GPA: " << gpaPoints 
                  << ", Quality Points: " << qualityPoints << "\n";
    }
    
    std::cout << "\nTotal Credits: " << totalCredits 
              << ", Total Quality Points: " << totalQualityPoints << "\n";
    
    double finalGPA = (totalCredits > 0) ? (totalQualityPoints / totalCredits) : 0.0;
    std::cout << "Overall GPA: " << finalGPA << " / 4.00\n";
}

// ============================================================================
// DATA PERSISTENCE
// ============================================================================

/**
 * Save data to the default file path
 */
bool GradeManager::saveData() const {
    return saveDataTo(dataFilePath);
}

/**
 * Save data to specified file
 * File format:
 *   FILE_VERSION
 *   COURSE_COUNT
 *   [COURSE]
 *   courseName|creditHours|gradeCount
 *   gradeData...
 *   [/COURSE]
 *   ...
 */
bool GradeManager::saveDataTo(const std::string& filePath) const {
    // Write everything to a temporary file first. The real file is replaced only
    // once every write has worked, so a full disk or a crash mid-save cannot
    // leave a half-written save file behind.
    const std::string tempPath = filePath + ".tmp";
    std::ofstream outFile(tempPath);

    if (!outFile.is_open()) {
        std::cerr << "Error: Could not open file for writing: " << tempPath << std::endl;
        return false;
    }

    try {
        // Write file header
        outFile << FILE_VERSION << "\n";
        outFile << courses.size() << "\n";

        // Write each course
        for (const auto& course : courses) {
            std::vector<std::string> courseStrings = course.toFileStrings();
            for (const auto& line : courseStrings) {
                outFile << line << "\n";
            }
        }

        // close() writes out what is still buffered. If any write failed (a full
        // disk, say), the stream is left in a failed state.
        outFile.close();
        if (outFile.fail()) {
            std::cerr << "Error: Could not write all the data to " << tempPath << std::endl;
            std::remove(tempPath.c_str());
            return false;
        }

    } catch (const std::exception& e) {
        std::cerr << "Error saving data: " << e.what() << std::endl;
        outFile.close();
        std::remove(tempPath.c_str());
        return false;
    }

    // Swap the finished file in. On macOS and Linux, rename replaces the old
    // file in one step. On Windows, rename refuses to replace a file that
    // exists, so the old one is removed first.
#ifdef _WIN32
    std::remove(filePath.c_str());
#endif
    if (std::rename(tempPath.c_str(), filePath.c_str()) != 0) {
        std::cerr << "Error: Could not replace " << filePath
                  << ". The new data is in " << tempPath << std::endl;
        return false;
    }

    // Note: Can't call markSaved() from const method
    // The calling code should handle this
    return true;
}

/**
 * Load data from the default file path
 */
bool GradeManager::loadData() {
    return loadDataFrom(dataFilePath);
}

/**
 * Load data from specified file
 * Handles missing or corrupted files gracefully
 */
bool GradeManager::loadDataFrom(const std::string& filePath) {
    loadWarning.clear();
    std::ifstream inFile(filePath);

    if (!inFile.is_open()) {
        // File doesn't exist - not an error, just start fresh
        return true;
    }

    std::string problem;  // why the file could not be read
    try {
        std::vector<std::string> lines;
        std::string line;
        
        // Read all lines into vector
        while (std::getline(inFile, line)) {
            // A file saved on Windows ends its lines with "\r\n". Read on macOS
            // or Linux, each line keeps the '\r', and "[COURSE]" no longer matches.
            if (!line.empty() && line.back() == '\r') {
                line.pop_back();
            }
            lines.push_back(line);
        }
        inFile.close();
        
        if (lines.empty()) {
            return true;  // Empty file
        }
        
        // Accept current and legacy Grade Tracker headers
        if (lines[0] != FILE_VERSION && lines[0] != "GRADETRACKER_V1.0") {
            std::cerr << "Warning: Data file version mismatch. Attempting to load anyway.\n";
        }
        
        // Get course count
        if (lines.size() < 2) {
            throw std::runtime_error("Invalid file format: missing course count");
        }
        
        size_t courseCount = std::stoul(lines[1]);
        
        // Clear existing data
        courses.clear();
        
        // Parse courses
        size_t currentLine = 2;
        for (size_t i = 0; i < courseCount; ++i) {
            if (currentLine >= lines.size()) {
                throw std::runtime_error("Unexpected end of file while reading courses");
            }
            
            size_t endIndex;
            Course course = Course::fromFileStrings(lines, currentLine, endIndex);
            courses.push_back(course);
            currentLine = endIndex;
        }
        
        dataModified = false;
        return true;

    } catch (const std::invalid_argument&) {
        problem = "a number in it is not valid";   // from std::stoi, stoul or stod
    } catch (const std::out_of_range&) {
        problem = "a number in it is too large";
    } catch (const std::exception& e) {
        problem = e.what();
    }

    // The file is there but cannot be read, so start with no courses. The next
    // save would replace the file, so copy it first and keep a warning that
    // main() shows after the banner, where clearing the screen cannot hide it.
    courses.clear();
    const std::string backupPath = backupFile(filePath);
    loadWarning = "Merit could not read " + filePath + ", so it started with no courses.\n"
                  "  Reason: " + problem + ".\n";
    if (!backupPath.empty()) {
        loadWarning += "  A copy of the file was saved as " + backupPath + ".\n";
    } else {
        loadWarning += "  Merit could not copy it either. Move it somewhere safe before you save,\n"
                       "  or the next save will replace it.\n";
    }
    return false;
}

const std::string& GradeManager::getLoadWarning() const {
    return loadWarning;
}

bool GradeManager::hasUnsavedChanges() const {
    return dataModified;
}

void GradeManager::markModified() {
    dataModified = true;
}

void GradeManager::markSaved() {
    dataModified = false;
}

std::string GradeManager::getDataFilePath() const {
    return dataFilePath;
}

void GradeManager::setDataFilePath(const std::string& filePath) {
    dataFilePath = filePath;
}

bool GradeManager::dataFileExists() const {
    std::ifstream file(dataFilePath);
    return file.good();
}

/**
 * Create a backup of the current data file
 * Backup filename: original_name.backup.timestamp
 */
bool GradeManager::createBackup() const {
    if (!dataFileExists()) {
        return false;  // Nothing to backup
    }
    return !backupFile(dataFilePath).empty();
}

/**
 * Copy a file to "<path>.backup.<timestamp>"
 * Streams do not throw by default, so each step is checked instead
 */
std::string GradeManager::backupFile(const std::string& path) {
    // Generate backup filename with timestamp
    auto now = std::chrono::system_clock::now();
    auto time = std::chrono::system_clock::to_time_t(now);

    std::ostringstream oss;
    oss << path << ".backup." << time;
    std::string backupPath = oss.str();

    std::ifstream src(path, std::ios::binary);
    std::ofstream dst(backupPath, std::ios::binary);
    if (!src.is_open() || !dst.is_open()) {
        return "";
    }

    // Copying an empty file inserts nothing, which marks dst as failed, so only
    // copy when there is something to copy
    if (src.peek() != std::ifstream::traits_type::eof()) {
        dst << src.rdbuf();
    }
    dst.close();
    if (dst.fail() || src.bad()) {
        return "";
    }
    return backupPath;
}

// ============================================================================
// DISPLAY METHODS
// ============================================================================

/**
 * Display a summary list of all courses
 */
void GradeManager::displayAllCourses() const {
    std::cout << std::fixed << std::setprecision(2);
    
    std::cout << "\nYour Courses\n";
    std::cout << "------------\n\n";
    
    if (courses.empty()) {
        std::cout << "No courses added yet. Add a course to get started.\n";
        return;
    }
    
    for (size_t i = 0; i < courses.size(); ++i) {
        const Course& course = courses[i];
        
        std::cout << (i + 1) << ". " << course.getCourseName() 
                  << " (" << course.getCreditHours() << " credits, " 
                  << course.getGradeCount() << " grades)";
        
        if (course.hasCountedGrades()) {
            double avg = course.computeCourseAverage();
            double gpa = Course::percentageToGPA(avg);
            std::cout << " - Average: " << avg << "%, GPA: " << gpa;
        }
        std::cout << "\n";
    }
}

/**
 * Display detailed information for all courses including grades
 */
void GradeManager::displayDetailedReport() const {
    std::cout << "\nDetailed Grade Report\n";
    std::cout << "---------------------\n\n";
    
    if (courses.empty()) {
        std::cout << "No courses to display.\n";
        return;
    }
    
    for (const auto& course : courses) {
        course.displayCourse();
        std::cout << "\n";
    }
    
    displayGPABreakdown();
}

/**
 * Display overall academic summary
 */
void GradeManager::displayOverallSummary() const {
    std::cout << std::fixed << std::setprecision(2);
    
    double overallGPA = computeOverallGPA();
    int totalCredits = computeTotalCredits();
    size_t totalCourses = courses.size();
    
    size_t totalGrades = 0;
    for (const auto& course : courses) {
        totalGrades += course.getGradeCount();
    }
    
    std::cout << "\nAcademic Summary\n";
    std::cout << "----------------\n";
    std::cout << "Total Courses: " << totalCourses << "\n";
    std::cout << "Total Assignments: " << totalGrades << "\n";
    std::cout << "Total Credit Hours: " << totalCredits << "\n";
    std::cout << "Overall GPA: " << overallGPA << " / 4.00\n";
}

// ============================================================================
// UTILITY METHODS
// ============================================================================

void GradeManager::clearAllData() {
    courses.clear();
    markModified();
}

/**
 * Export all data to CSV format for external use
 * Format: CourseName, AssignmentName, ScoreEarned, ScorePossible, Weight, Percentage
 */
bool GradeManager::exportToCSV(const std::string& filePath) const {
    std::ofstream outFile(filePath);
    
    if (!outFile.is_open()) {
        return false;
    }
    
    // CSV Header
    outFile << "Course,Assignment,Score Earned,Score Possible,Weight,Percentage\n";
    
    for (const auto& course : courses) {
        const auto& grades = course.getAllGrades();
        
        if (grades.empty()) {
            // Write course with no grades
            outFile << csvField(course.getCourseName()) << ",,,,,\n";
        } else {
            for (const auto& grade : grades) {
                outFile << csvField(course.getCourseName()) << ","
                        << csvField(grade.getAssignmentName()) << ","
                        << grade.getScoreEarned() << ","
                        << grade.getScorePossible() << ","
                        << grade.getWeight() << ","
                        << grade.calculatePercentage() << "\n";
            }
        }
    }

    // close() writes out what is still buffered. A failed write anywhere (a full
    // disk, say) leaves the stream failed, so report that instead of success.
    outFile.close();
    return !outFile.fail();
}

