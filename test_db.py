import mysql.connector

try:
    conn = mysql.connector.connect(
        host="localhost",
        port=3306,
        user="root",
        password="",
        database="ar_tryon_db"
    )
    print("SUCCESS")
    conn.close()
except Exception as e:
    print("ERROR", str(e))

print("done")