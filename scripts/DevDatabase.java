import java.sql.DriverManager;

/** Initializes only the two dedicated local development databases. */
class DevDatabase {
    public static void main(String[] args) throws Exception {
        String port = System.getenv().getOrDefault("FTS_PG_PORT", "55432");
        if (!port.matches("[0-9]{2,5}")) throw new IllegalArgumentException("Invalid local PostgreSQL port");
        try (var connection = DriverManager.getConnection("jdbc:postgresql://127.0.0.1:" + port + "/postgres", "fts", "");
             var statement = connection.createStatement()) {
            for (String database : new String[]{"fts", "fts_test"}) {
                try (var existing = statement.executeQuery("SELECT 1 FROM pg_database WHERE datname='" + database + "'")) {
                    if (existing.next()) continue;
                }
                statement.executeUpdate("CREATE DATABASE " + database + " ENCODING 'UTF8'");
                System.out.println("Created local database " + database);
            }
            try (var version = statement.executeQuery("SELECT version()")) {
                version.next(); System.out.println(version.getString(1));
            }
        }
    }
}
