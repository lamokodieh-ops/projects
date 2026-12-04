//Libraries used
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stddef.h>
#include <time.h>
#include <ctype.h>//isspace(), for trimming spaces off typed answers
#include <errno.h>//errno and ERANGE, for spotting numbers too big to store

#ifdef _WIN32
//Windows needs its own function to replace a file in one step (see replace_file)
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#endif

//Binary file for storing credentials
#define credentials_file "credentials.bin"
//Binary file for storing event data
#define event_file "events.bin"
#define EVENT_FILE_MAGIC "KRS1"
//Saves are written to these temp files first, then moved over the real files in one step
#define credentials_temp_file "credentials.bin.tmp"
#define event_temp_file "events.bin.tmp"

// Structure for various events
typedef struct event{
    int year;
    int month;
    int day;
    char type[20];// anniversary,birthday etc.
    char category[20];// friend, family etc.
    char name[20];//name of the event
    struct event* next;
}event;

#define EVENT_RECORD_SIZE offsetof(event, next)

//Structure for storage of credentials
typedef struct credentials{
    char username[20];
    char password[20];
}credentials;

//What happened when reading one line of input
typedef enum{
    LINE_OK,//a whole line was read
    LINE_END,//the input ended (Ctrl-D, or the end of a piped file)
    LINE_TOO_LONG//the line did not fit, and the rest of it was thrown away
}line_status;


//FUNCTIONS

//Function for moving a finished temp file over the real file in one step,
//so the real file is always the old version or the new one, never half written
static int replace_file(const char* temp_path, const char* path){
#ifdef _WIN32
    //rename() on Windows refuses to overwrite a file, so ask Windows to replace it
    return MoveFileExA(temp_path, path, MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != 0;
#else
    //rename() on Linux and macOS replaces the old file in one step
    return rename(temp_path, path) == 0;
#endif
}

//Function for finishing a save: close the temp file, then move it over the real file
//ok says whether every write so far worked. Returns 1 if the save worked, 0 if not.
//On failure the temp file is deleted and the real file is left exactly as it was.
static int finish_save(FILE* file, int ok, const char* temp_path, const char* path){
    //fclose writes out anything still buffered, so a full disk can show up here too
    if(fclose(file) != 0){
        ok = 0;
    }
    if(ok && !replace_file(temp_path, path)){
        ok = 0;
    }
    if(!ok){
        remove(temp_path);//the real file was never touched, so nothing is lost if this fails too
    }
    return ok;
}

//Function for saving credentials if none exists
//Returns 1 if they were saved, 0 if not
int save_credentials(const credentials* cred){
    int ok = 0;
    FILE* file = fopen(credentials_temp_file,"wb");
    if(file != NULL){
        ok = fwrite(cred,sizeof(credentials),1,file) == 1;
        ok = finish_save(file, ok, credentials_temp_file, credentials_file);
    }
    if(!ok){
        printf("\nError....\nCould not access credentials\n");
    }
    return ok;
}

//Function for checking if credentials already exist
//Returns 1 if they were read, 0 if there are none or they could not be read
int load_credentials(credentials* cred){
    FILE* file = fopen(credentials_file,"rb");
    if(file == NULL){
        return 0;
    }
    //number of elements to be read is set to 1 because the application takes only 1 set of credentials
    int read_ok = fread(cred,sizeof(credentials),1,file) == 1;
    fclose(file);

    //A damaged file might hold text with no '\0' at the end, so add one to stay inside the arrays
    cred->username[sizeof(cred->username) - 1] = '\0';
    cred->password[sizeof(cred->password) - 1] = '\0';
    if(!read_ok || cred->username[0] == '\0' || cred->password[0] == '\0'){
        //An empty or cut off file: say so, then set up the account again
        printf("\nCould not read %s. It may be damaged.\n", credentials_file);
        memset(cred, 0, sizeof(*cred));
        return 0;
    }
    return 1;
}

//Function for writing one event to the events file
static int write_event_record(FILE* file, const event* item) {
    return fwrite(item, EVENT_RECORD_SIZE, 1, file) == 1;
}

//Function for reading one event of record_size bytes from the events file
//Returns 1 when a whole event was read, 0 at the end of the file,
//and -1 when the file stops part way through an event or cannot be read
static int read_event_record(FILE* file, event* item, size_t record_size) {
    size_t got = fread(item, 1, record_size, file);
    if (got != record_size) {
        return (got == 0 && !ferror(file)) ? 0 : -1;
    }
    item->next = NULL;
    //A damaged file might hold text with no '\0' at the end, so add one to stay inside the arrays
    item->type[sizeof(item->type) - 1] = '\0';
    item->category[sizeof(item->category) - 1] = '\0';
    item->name[sizeof(item->name) - 1] = '\0';
    return 1;
}

//Function for reading one line of input into text, which holds size-1 characters plus the '\0'
//Spaces at the start and end are dropped. Reading the whole line means nothing is left
//behind to spill into the next question, even when someone types letters or a very long line.
static line_status read_line(char* text, size_t size){
    size_t length = 0;
    int too_long = 0;
    int c;
    while((c = getchar()) != EOF && c != '\n'){
        if(length == 0 && isspace(c)){
            continue;//skip spaces before the answer
        }
        if(length + 1 < size){
            text[length++] = (char)c;
        }
        else if(!isspace(c)){
            too_long = 1;//this character did not fit, so keep reading to throw the rest of the line away
        }
    }
    //drop spaces after the answer
    while(length > 0 && isspace((unsigned char)text[length - 1])){
        length--;
    }
    //fill the rest with '\0', so nothing left over from an earlier answer is ever saved
    memset(text + length, 0, size - length);

    if(c == EOF && length == 0 && !too_long){
        return LINE_END;
    }
    return too_long ? LINE_TOO_LONG : LINE_OK;
}

//Function for asking a question until the answer is something that fits in text
//Returns 1 with the answer in text, or 0 if the input ended first
static int ask_text(const char* question, char* text, size_t size){
    while(1){
        printf("%s", question);
        line_status status = read_line(text, size);
        if(status == LINE_END){
            return 0;
        }
        if(status == LINE_TOO_LONG){
            printf("Too long. Use up to %d characters.\n", (int)(size - 1));
        }
        else if(text[0] == '\0'){
            printf("Please type something.\n");
        }
        else{
            return 1;
        }
    }
}

//Function for reading a whole number from the start of *text, then moving *text past it
//Returns 1 if a number was there, 0 if not or if it is too big to store
static int take_number(const char** text, long* number){
    char* end;
    errno = 0;
    *number = strtol(*text, &end, 10);
    if(end == *text || errno == ERANGE){
        return 0;
    }
    *text = end;
    return 1;
}

//Function for checking that a date is on the calendar: no month 13, no 30 February
static int is_real_date(long year, long month, long day){
    static const int days_in_month[12] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
    //years stay at 4 digits, so dates always print as YYYY-MM-DD
    if(year < 1 || year > 9999 || month < 1 || month > 12 || day < 1){
        return 0;
    }
    int last_day = days_in_month[month - 1];
    //February has 29 days in leap years: every 4th year, except century years not divisible by 400
    if(month == 2 && ((year % 4 == 0 && year % 100 != 0) || year % 400 == 0)){
        last_day = 29;
    }
    return day <= last_day;
}

//Function for asking for a date until the answer is a real one
//Dates can be typed as YYYY MM DD, or as YYYY-MM-DD the way Kairos prints them
//Returns 1 with the date filled in, or 0 if the input ended first
static int ask_date(const char* question, int* year, int* month, int* day){
    char line[64];
    while(1){
        printf("%s", question);
        line_status status = read_line(line, sizeof(line));
        if(status == LINE_END){
            return 0;
        }
        long parts[3] = {0, 0, 0};
        const char* rest = line;
        int ok = (status == LINE_OK);
        for(int i = 0; ok && i < 3; i++){
            if(i > 0 && (*rest == '-' || *rest == '/')){
                rest++;//one dash or slash may sit between the numbers
            }
            ok = take_number(&rest, &parts[i]);
        }
        if(ok && *rest == '\0' && is_real_date(parts[0], parts[1], parts[2])){
            *year = (int)parts[0];
            *month = (int)parts[1];
            *day = (int)parts[2];
            return 1;
        }
        printf("That is not a real date. Use YYYY MM DD, for example 2001 03 14.\n");
    }
}

//Function for checking if credentials are correct and creating if there is none
int authenticate(){
    credentials cred;
    //start from all zeros, so the unused bytes saved to credentials.bin are zeros and not leftover memory
    memset(&cred, 0, sizeof(cred));
    //attempting to load credentials, creating credentials if none found
    if(load_credentials(&cred)== 0){
        printf("\nSet up a new account\n");
        //ask_text returns 0 if the input ends before an answer is typed
        if(!ask_text("Enter a username: \n", cred.username, sizeof(cred.username)) ||
           !ask_text("Enter a password: \n", cred.password, sizeof(cred.password))){
            return 0;
        }
        if(!save_credentials(&cred)){
            return 0;
        }
        printf("Account created.\nRestart program to log in.\n");
        return 0;
    }

    char username[20];
    char password[20];
    if(!ask_text("Username: ", username, sizeof(username)) ||
       !ask_text("Password: ", password, sizeof(password))){
        return 0;
    }

    //comparing username and password for authentication
    if(strcmp(username,cred.username) == 0 && strcmp(password,cred.password) == 0){
        return 1;
    }
    else{
        printf("Incorrect username or password.\n");
        return 0;
    }
}

//Function for loading database
//Returns 1 when the events were loaded (or there are none yet), 0 if they could not be
int load_database(event** head){
    FILE* file = fopen(event_file,"rb");
    if(file == NULL){
        printf("No events yet...");
        return 1;
    }

    char magic[4];
    size_t magic_read = fread(magic, 1, 4, file);
    int modern = (magic_read == 4 && memcmp(magic, EVENT_FILE_MAGIC, 4) == 0);
    if(!modern){
        rewind(file);
    }
    //Files from older versions have no KRS1 tag and hold whole structs, pointer included
    size_t record_size = modern ? EVENT_RECORD_SIZE : sizeof(event);

    //Walk to the end of the list, so each loaded event goes after the last one.
    //That keeps the order they were saved in (newest first), so after a restart
    //edit and delete still find the most recently added event with a given name.
    event** end = head;
    while(*end){
        end = &(*end)->next;
    }

    int status;
    event temp;
    memset(&temp, 0, sizeof(temp));
    while((status = read_event_record(file, &temp, record_size)) == 1){
        event* new_event= (event*)malloc(sizeof(event));
        if(new_event == NULL){
            printf("Memory allocation error\n");
            fclose(file);
            return 0;
        }
        *new_event=temp;
        new_event->next = NULL;
        *end = new_event;
        end = &new_event->next;
        memset(&temp, 0, sizeof(temp));
    }
    fclose(file);

    if(status < 0){
        //Stop before anything is saved, so the damaged file is never overwritten
        printf("\nCould not read %s. It may be damaged.\n", event_file);
        printf("Kairos has not changed it. Move it to another folder to start again with no events.\n");
        return 0;
    }
    return 1;
}

//Function for saving database
//Events go to a temp file that then replaces events.bin in one step, so a full disk
//or a crash part way through can never wipe the events that were already saved
//Returns 1 if the events were saved, 0 if not (events.bin is then left as it was)
int save_database(event* head){
    int ok = 0;
    FILE* file = fopen(event_temp_file,"wb");
    if(file != NULL){
        ok = fwrite(EVENT_FILE_MAGIC, 1, 4, file) == 4;
        event* current = head;
        while(ok && current){
            ok = write_event_record(file, current);
            current = current->next;
        }
        ok = finish_save(file, ok, event_temp_file, event_file);
    }
    if(!ok){
        printf("\nError....\nCould not save database\n");
    }
    return ok;
}

//Function for adding an event
void add_event(event** head){
    //calloc sets every byte to zero, so no leftover memory ends up in events.bin
    event* new_event = (event*)calloc(1, sizeof(event));
    if(new_event == NULL){
        printf("Memory allocation error\n");
        return;
    }

    //Each question returns 0 if the input ends, and then the half typed event is dropped
    if(!ask_date("\nEnter year, month and day: ", &new_event->year, &new_event->month, &new_event->day) ||
       !ask_text("\nEnter type of event(eg. birthday,anniversary etc.): ", new_event->type, sizeof(new_event->type)) ||
       !ask_text("\nEnter category of event(eg. family,friend etc.): ", new_event->category, sizeof(new_event->category)) ||
       !ask_text("\nEnter name of event: ", new_event->name, sizeof(new_event->name))){
        free(new_event);
        return;
    }

    new_event->next = *head;
    *head = new_event;
    printf("\nEvent added.\n");
}


//Function for editing an event
void edit_event(event* head){
    char name[20];

    if(!ask_text("\nEnter the name of the event to edit: ", name, sizeof(name))){
        return;
    }

    event* current = head;
    while (current) {
        if (strcmp(current->name, name) == 0) {
            printf("\nEditing event: '%s'.\n", name);

            //The new details go into a blank copy first, so the event only changes once every answer is in
            event updated;
            memset(&updated, 0, sizeof(updated));
            if(!ask_date("\nEnter new year, month, and day: ", &updated.year, &updated.month, &updated.day) ||
               !ask_text("\nEnter new type: ", updated.type, sizeof(updated.type)) ||
               !ask_text("\nEnter new category: ", updated.category, sizeof(updated.category)) ||
               !ask_text("\nEnter new name: ", updated.name, sizeof(updated.name))){
                return;//the input ended, so the event stays as it was
            }
            updated.next = current->next;
            *current = updated;

            printf("\nEvent updated.\n");
            return;
        }
        current = current->next;
    }
    printf("\nEvent not found.\n");
}

//Function for deleting an event
void delete_event(event** head){
    char name[20];

    if(!ask_text("\nEnter the name of the event to delete: ", name, sizeof(name))){
        return;
    }

    event* current = *head;
    event* prev = NULL;
    while (current) {
        if (strcmp(current->name, name) == 0) {
            if(prev){
                prev->next = current->next;
            }
            else {
                    *head = current->next;
            }
            free(current);
            printf("Event deleted.\n");
            return;
        }
        prev = current;
        current = current->next;
    }
    printf("Event not found.\n");
}

//Function for displaying an event based on category
void display_by_category(event* head){
    char category[20];

    if(!ask_text("\nEnter category to display by:\n", category, sizeof(category))){
        return;
    }

    event* current = head;
    printf("\nEvents in category '%s':\n\n", category);
    int check = 0;
    while (current) {
        if (strcmp(current->category, category) == 0) {
            if(printf("Event date: %04d-%02d-%02d\nEvent name: %s\nEvent type: %s\n\n", current->year, current->month, current->day, current->name, current->type)){
                check++;
            }
        }

        current = current->next;
    }
     if(check == 0){
            printf("No events found\n");
        }
}

//Function for displaying an event based on date
void display_by_date(event* head){
int year, month, day;

    if(!ask_date("\nEnter date (YYYY MM DD): ", &year, &month, &day)){
        return;
    }

    event* current = head;
    printf("\nEvents on %04d-%02d-%02d:\n\n", year, month, day);

    int check=0;//variable which is modified whenever an event is found and printed
    while (current) {
        if (current->year == year && current->month == month && current->day == day) {
            printf("Event name: %s\nEvent type: %s\nEvent category: %s\n\n", current->name, current->type, current->category);
            check++;
        }
        current = current->next;
    }
    if(check == 0){
        printf("\nNo events found\n");
    }
}


//Function for displaying recent and upcoming events
void display_recent(event* head){
 time_t t = time(NULL);
    //localtime gives back NULL if it cannot work out today's date
    struct tm* today = localtime(&t);
    if(today == NULL){
        printf("\nCould not read today's date.\n");
        return;
    }
    struct tm now = *today;

    event* current = head;
    printf("\nRecent and upcoming events:\n\n");
    int check=0;//variable which is modified whenever an event is found and printed
     while (current) {

        //When it is a month between two other months
        if(now.tm_mon != 0 && now.tm_mon != 11){
            if (((now.tm_year + 1900)== current->year)&&((now.tm_mon+1)==current->month||(now.tm_mon)==current->month||(now.tm_mon+2)==current->month)) {
                printf("Event date: %04d-%02d-%02d\nEvent name: %s\nEvent type: %s\nEvent category: %s\n\n", current->year, current->month, current->day, current->name, current->type, current->category);
                    check++;
            }
        }

       //When the month is January
        if(now.tm_mon == 0){
            if ((current->year==(now.tm_year + 1900) )&&((now.tm_mon+1)==current->month||(now.tm_mon+2)==current->month)) {
            printf("Event date: %04d-%02d-%02d\nEvent name: %s\nEvent type: %s\nEvent category: %s\n\n", current->year, current->month, current->day, current->name, current->type, current->category);
                    check++;
            }
            else if((current->year == (now.tm_year + 1899))&&(current->month == 12)){
                printf("Event date: %04d-%02d-%02d\nEvent name: %s\nEvent type: %s\nEvent category: %s\n\n", current->year, current->month, current->day, current->name, current->type, current->category);
                    check++;
                    }
        }

     //When the month is December
        if(now.tm_mon == 11){
            if ((current->year ==(now.tm_year + 1900) )&&((now.tm_mon+1)==current->month||(now.tm_mon)==current->month)) {
            printf("Event date: %04d-%02d-%02d\nEvent name: %s\nEvent type: %s\nEvent category: %s\n\n", current->year, current->month, current->day, current->name, current->type, current->category);
                    check++;
            }
            else if((current->year == (now.tm_year + 1901))&&(current->month == 1)){
                printf("Event date: %04d-%02d-%02d\nEvent name: %s\nEvent type: %s\nEvent category: %s\n\n", current->year, current->month, current->day, current->name, current->type, current->category);
                    check++;
                    }
        }


 current = current->next;
}

    if(check == 0){
        printf("\nNo events found\n");
    }

}

//Function for freeing all allocated memory
void free_events(event* head){
    event* current;
    while(head){
        current = head;
        head = head->next;
        free(current);
    }
}

//Main program
int main(){
    event* events = NULL;
    if(authenticate()== 0){
        printf("\nExiting.....\n");
        return 0;
    }

    //If events.bin cannot be read, stop here so it is never overwritten
    if(!load_database(&events)){
        free_events(events);
        printf("\nExiting.....\n");
        return 1;
    }

    int exit_code = 0;
    int choice;
    do{
        printf("\n\nKairos: Personal Event Tracker\n1. Add event\n2. Edit event\n3. Delete event\n4. Display events by category\n5. Display events by date\n6. Display recent and upcoming events\n0. Save and Exit\n");
        printf("Enter command: ");

        //Read the whole line, so letters or extra words cannot spill into the next question
        char line[32];
        line_status status = read_line(line, sizeof(line));
        const char* rest = line;
        long number;
        if(status == LINE_END){
            printf("\n");
            choice = 0;//the input ended (Ctrl-D), so save and exit the same way as option 0
        }
        else if(status == LINE_OK && take_number(&rest, &number) && *rest == '\0' && number >= 0 && number <= 6){
            choice = (int)number;
        }
        else{
            choice = -1;//not one of the menu numbers, so the default case below says so
        }

        switch(choice){
        case 1:
            add_event(&events);
            save_database(events);//the save_database function is used after every function that modifies data
            break;
         case 2:
            edit_event(events);
            save_database(events);
            break;
        case 3:
            delete_event(&events);
            save_database(events);
            break;
        case 4:
            display_by_category(events);
            break;
        case 5:
            display_by_date(events);
            break;
        case 6:
            display_recent(events);
            break;
        case 0:
            printf("\nThanks for using Kairos.\nExiting...\n");
            if(!save_database(events)){
                exit_code = 1;//tell the shell that the last save failed
            }
            free_events(events);
            break;
        default:
            printf("\nInvalid command.\n");
            }
    }while (choice != 0);

return exit_code;
}
